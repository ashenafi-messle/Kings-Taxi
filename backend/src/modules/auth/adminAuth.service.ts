import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { prisma, isDbConnectionError } from '../../core/database/prisma';
import { env } from '../../config/env';
import { logger } from '../../core/logging/logger';
import { AppError } from '../../core/errors/appError';
import { auditService } from '../../core/audit/audit.service';
import { EmailService } from '../../integrations/email/email.service';
import { UserRoleType, AccountStatus } from '@prisma/client';

const SCRYPT_OPTIONS: crypto.ScryptOptions = {
  N: 16384,
  r: 8,
  p: 1,
  maxmem: 32 * 1024 * 1024,
};

function hashPasswordAsync(password: string, salt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, SCRYPT_OPTIONS, (err, derivedKey) => {
      if (err) return reject(err);
      resolve(derivedKey.toString('hex'));
    });
  });
}

function hashPasswordSync(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64, SCRYPT_OPTIONS).toString('hex');
}

function verifyPasswordAsync(password: string, storedHash: string, salt: string): Promise<boolean> {
  return hashPasswordAsync(password, salt).then((computed) => {
    if (computed.length !== storedHash.length) return false;
    return crypto.timingSafeEqual(Buffer.from(computed, 'hex'), Buffer.from(storedHash, 'hex'));
  });
}

function maskEmail(email: string): string {
  if (!email || !email.includes('@')) return '***';
  const [user, domain] = email.split('@');
  const maskedUser = user.length > 2 ? `${user[0]}***${user[user.length - 1]}` : `${user[0]}***`;
  return `${maskedUser}@${domain}`;
}

export interface AdminUserRecord {
  id: string;
  fullName: string;
  email: string;
  phoneNumber?: string | null;
  passwordHash: string;
  passwordSalt?: string | null;
  role: UserRoleType;
  avatarUrl?: string | null;
  department?: string | null;
  accountStatus: AccountStatus;
  mustChangePassword: boolean;
  lastLoginAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminResetSessionData {
  id: string;
  adminUserId: string;
  email: string;
  otpHash: string;
  salt: string;
  expiresAt: Date;
  attempts: number;
  maxAttempts: number;
  resendCooldownUntil: Date;
  isVerified: boolean;
  verifiedAt?: Date | null;
  resetTokenHash?: string | null;
  resetTokenExpiresAt?: Date | null;
  isConsumed: boolean;
  consumedAt?: Date | null;
  ipAddress?: string;
  userAgent?: string;
  createdAt: Date;
  updatedAt: Date;
}

// In-memory administrator records are restricted to test fixtures and non-authentication fallbacks.
const inMemoryAdmins = new Map<string, AdminUserRecord>();
const inMemoryResets = new Map<string, AdminResetSessionData>();

export interface AdminRefreshTokenRecord {
  id: string;
  userId: string;
  userType: UserRoleType;
  tokenHash: string;
  familyId: string;
  isRevoked: boolean;
  revokedAt: Date | null;
  expiresAt: Date;
  ipAddress?: string | null;
  userAgent?: string | null;
  adminId?: string | null;
  createdAt: Date;
}
const inMemoryAdminRefreshTokens = new Map<string, AdminRefreshTokenRecord>();

export function seedAdminForTesting(params: {
  id: string;
  fullName: string;
  email: string;
  password: string;
  department?: string;
}): void {
  if (env.NODE_ENV !== 'test') {
    throw new Error('Test administrator fixtures are only available in test environments.');
  }

  const email = params.email.trim().toLowerCase();
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = hashPasswordSync(params.password, salt);
  inMemoryAdmins.set(email, {
    id: params.id,
    fullName: params.fullName,
    email,
    passwordHash: `${hash}:${salt}`,
    passwordSalt: salt,
    role: UserRoleType.SUPER_ADMIN,
    avatarUrl: '/branding/kings-taxi-monogram.png',
    department: params.department,
    accountStatus: AccountStatus.ACTIVE,
    mustChangePassword: false,
    lastLoginAt: null,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date(),
  });
}

export const SUPER_ADMIN_PERMISSIONS = [
  'manage_all',
  'drivers_read_write',
  'vehicles_read_write',
  'passengers_read_write',
  'hotels_read_write',
  'heritage_read_write',
  'hotel_bookings_read_write',
  'heritage_bookings_read_write',
  'rides_monitoring',
  'financial_analytics',
  'system_settings',
  'support_read_write',
  'administrators_manage',
];

export class AdminAuthService {
  private static instance: AdminAuthService;

  public static getInstance(): AdminAuthService {
    if (!AdminAuthService.instance) {
      AdminAuthService.instance = new AdminAuthService();
    }
    return AdminAuthService.instance;
  }

  /**
   * Real Super Admin Login against PostgreSQL on VPS
   */
  public async login(params: {
    email: string;
    password: string;
    ipAddress?: string;
    userAgent?: string;
  }) {
    const cleanEmail = params.email.trim().toLowerCase();
    let admin: AdminUserRecord | null = null;

    // Test accounts are intentionally isolated from PostgreSQL.
    if (env.NODE_ENV === 'test') {
      admin = inMemoryAdmins.get(cleanEmail) || null;
    } else {
      try {
        const dbAdmin = await prisma.adminUser.findUnique({
          where: { email: cleanEmail },
        });
        if (dbAdmin) {
          admin = dbAdmin as AdminUserRecord;
        }
      } catch (err: any) {
        logger.warn({ err: err.message }, '[AdminAuthService] Database lookup failed during login');
      }
    }

    if (!admin) {
      // Record failed audit attempt for unidentified account attempt
      await auditService.record({
        actorId: cleanEmail,
        actorType: 'ADMIN',
        action: 'ADMIN_LOGIN_FAILED',
        entityType: 'AdminUser',
        entityId: 'unidentified',
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
        metadata: { reason: 'Account does not exist' },
      });
      throw new AppError('Invalid administrator credentials.', 401, 'INVALID_CREDENTIALS');
    }

    if (admin.accountStatus !== AccountStatus.ACTIVE) {
      throw new AppError('This administrator account has been deactivated or suspended.', 403, 'ACCOUNT_INACTIVE');
    }

    if (admin.role !== UserRoleType.SUPER_ADMIN && admin.role !== UserRoleType.ADMIN) {
      throw new AppError('Access denied. Administrator privileges required.', 403, 'INSUFFICIENT_PERMISSIONS');
    }

    // 3. Verify password
    let isValid = false;
    if (admin.passwordHash.includes(':')) {
      const [hash, salt] = admin.passwordHash.split(':');
      isValid = await verifyPasswordAsync(params.password, hash, salt);
    } else if (admin.passwordSalt) {
      isValid = await verifyPasswordAsync(params.password, admin.passwordHash, admin.passwordSalt);
    }

    if (!isValid) {
      // Record failed audit attempt
      await auditService.record({
        actorId: cleanEmail,
        actorType: 'ADMIN',
        action: 'ADMIN_LOGIN_FAILED',
        entityType: 'AdminUser',
        entityId: admin.id,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
        metadata: { reason: 'Incorrect password' },
      });
      throw new AppError('Invalid administrator credentials.', 401, 'INVALID_CREDENTIALS');
    }

    // 4. Update last login timestamp
    const now = new Date();
    admin.lastLoginAt = now;
    if (env.NODE_ENV !== 'test') {
      try {
        await prisma.adminUser.update({
          where: { id: admin.id },
          data: { lastLoginAt: now },
        });
      } catch {
        // Non-blocking in fallback mode
      }
    }

    const sessionId = `fam_adm_${Date.now()}_${crypto.randomBytes(8).toString('hex')}`;
    const refreshToken = await this.createRefreshToken(
      admin.id,
      admin.role,
      sessionId,
      params.ipAddress,
      params.userAgent
    );

    // Bind each access token to the persisted, revocable refresh-token family.
    const token = jwt.sign(
      {
        sub: admin.id,
        role: admin.role,
        email: admin.email,
        sessionId,
        permissions: SUPER_ADMIN_PERMISSIONS,
      },
      env.JWT_ACCESS_SECRET,
      { expiresIn: (env.ACCESS_TOKEN_EXPIRY || '15m') as any }
    );

    // 6. Record successful audit log
    await auditService.record({
      actorId: admin.id,
      actorType: 'ADMIN',
      action: 'ADMIN_LOGIN_SUCCESS',
      entityType: 'AdminUser',
      entityId: admin.id,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      metadata: {
        email: admin.email,
        role: admin.role,
      },
    });

    return {
      token,
      refreshToken,
      user: {
        id: admin.id,
        name: admin.fullName,
        email: admin.email,
        role: admin.role,
        department: admin.department || 'Executive Operations',
        avatarUrl: admin.avatarUrl || '/branding/kings-taxi-monogram.png',
        phone: admin.phoneNumber || undefined,
        status: admin.accountStatus,
        mustChangePassword: false,
        permissions: SUPER_ADMIN_PERMISSIONS,
        lastLoginAt: now.toISOString(),
        createdAt: admin.createdAt.toISOString(),
      },
    };
  }

  /**
   * Persists and rotates cryptographically secure refresh tokens in PostgreSQL
   */
  public async createRefreshToken(
    adminId: string,
    role: UserRoleType,
    familyId?: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<string> {
    const rawToken = `kt_adm_rf_${Date.now()}_${crypto.randomBytes(32).toString('hex')}`;
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const tokenFamily = familyId || `fam_adm_${Date.now()}_${crypto.randomBytes(8).toString('hex')}`;
    const id = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

    const recordData: AdminRefreshTokenRecord = {
      id,
      userId: adminId,
      userType: role,
      tokenHash,
      familyId: tokenFamily,
      isRevoked: false,
      revokedAt: null,
      expiresAt,
      ipAddress: ipAddress || null,
      userAgent: userAgent || null,
      adminId,
      createdAt: new Date(),
    };

    // Store in-memory for resilience & tests
    inMemoryAdminRefreshTokens.set(tokenHash, recordData);

    if (env.NODE_ENV !== 'test') {
      try {
        await prisma.refreshToken.create({
          data: {
            id,
            userId: adminId,
            userType: role,
            tokenHash,
            familyId: tokenFamily,
            expiresAt,
            ipAddress: ipAddress || null,
            userAgent: userAgent || null,
            adminId,
          },
        });
      } catch (err: any) {
        if (env.NODE_ENV === 'production') {
          inMemoryAdminRefreshTokens.delete(tokenHash);
          logger.error({ err: err.message }, '[AdminAuthService] Could not persist administrator session');
          throw new AppError('Authentication service temporarily unavailable.', 503, 'SERVICE_UNAVAILABLE');
        }
        if (!isDbConnectionError(err)) {
          logger.warn({ err: err.message }, '[AdminAuthService] Non-fatal DB error saving refresh token');
        }
      }
    }

    return rawToken;
  }

  /**
   * Atomic Admin Token Refresh with Family Reuse Detection
   */
  public async refreshToken(rawRefreshToken: string, ipAddress?: string, userAgent?: string) {
    if (!rawRefreshToken || typeof rawRefreshToken !== 'string') {
      throw new AppError('Refresh token is required', 400, 'BAD_REQUEST');
    }

    const tokenHash = crypto.createHash('sha256').update(rawRefreshToken).digest('hex');

    let storedToken: any = null;
    let usingMemoryFallback = false;

    if (env.NODE_ENV === 'test') {
      storedToken = inMemoryAdminRefreshTokens.get(tokenHash) || null;
      usingMemoryFallback = true;
    } else {
      try {
        storedToken = await prisma.refreshToken.findUnique({
          where: { tokenHash },
          include: { admin: true },
        });
      } catch (err: any) {
        if (isDbConnectionError(err) && env.NODE_ENV !== 'production') {
          storedToken = inMemoryAdminRefreshTokens.get(tokenHash) || null;
          usingMemoryFallback = true;
        } else {
          logger.error({ err }, '[AdminAuthService] Database error looking up refresh token');
          throw new AppError('Authentication service temporarily unavailable.', 503, 'SERVICE_UNAVAILABLE');
        }
      }
    }

    if (!storedToken && usingMemoryFallback && inMemoryAdminRefreshTokens.has(tokenHash)) {
      storedToken = inMemoryAdminRefreshTokens.get(tokenHash);
      usingMemoryFallback = true;
    }

    if (!storedToken) {
      throw new AppError('Refresh token is invalid or expired', 401, 'INVALID_REFRESH_TOKEN');
    }

    // 1. REUSE DETECTION: If token is already revoked, an attacker or compromised client is replaying it!
    if (storedToken.isRevoked) {
      logger.warn(
        { familyId: storedToken.familyId, adminId: storedToken.userId },
        '[SecurityAlert] Revoked admin refresh token replayed! Terminating entire token family.'
      );

      // Revoke in memory
      for (const [hash, tok] of inMemoryAdminRefreshTokens.entries()) {
        if (tok.familyId === storedToken.familyId && !tok.isRevoked) {
          inMemoryAdminRefreshTokens.set(hash, { ...tok, isRevoked: true, revokedAt: new Date() });
        }
      }

      // Revoke in PostgreSQL
      if (!usingMemoryFallback) {
        try {
          await prisma.refreshToken.updateMany({
            where: { familyId: storedToken.familyId, isRevoked: false },
            data: { isRevoked: true, revokedAt: new Date() },
          });
        } catch (err: any) {
          if (!isDbConnectionError(err)) {
            logger.error({ err, familyId: storedToken.familyId }, '[SecurityAlert] Failed to revoke compromised admin token family in DB');
            throw new AppError('Authentication service temporarily unavailable.', 503, 'SERVICE_UNAVAILABLE');
          }
        }
      }

      throw new AppError(
        'Compromised session token replayed. All sessions have been terminated for security.',
        401,
        'REFRESH_TOKEN_REVOKED'
      );
    }

    // 2. Expiration check
    if (Date.now() >= new Date(storedToken.expiresAt).getTime()) {
      throw new AppError('Refresh token has expired', 401, 'EXPIRED_REFRESH_TOKEN');
    }

    // 3. Admin user verification
    let admin: AdminUserRecord | null = storedToken.admin as any;
    if (!admin && env.NODE_ENV !== 'test') {
      try {
        const dbAdmin = await prisma.adminUser.findUnique({
          where: { id: storedToken.userId },
        });
        if (dbAdmin) admin = dbAdmin as AdminUserRecord;
      } catch {
        // fallback
      }
    }
    if (!admin) {
      for (const a of inMemoryAdmins.values()) {
        if (a.id === storedToken.userId) {
          admin = a;
          break;
        }
      }
    }

    if (!admin) {
      throw new AppError('Administrator account associated with this session no longer exists.', 401, 'ACCOUNT_NOT_FOUND');
    }

    if (
      storedToken.userId !== admin.id ||
      storedToken.adminId !== admin.id ||
      storedToken.userType !== admin.role
    ) {
      throw new AppError('Administrator session is invalid.', 401, 'INVALID_REFRESH_TOKEN');
    }

    if (admin.accountStatus !== AccountStatus.ACTIVE) {
      throw new AppError('This administrator account has been deactivated or suspended.', 403, 'ACCOUNT_INACTIVE');
    }

    if (admin.role !== UserRoleType.SUPER_ADMIN && admin.role !== UserRoleType.ADMIN) {
      throw new AppError('Access denied. Administrator privileges required.', 403, 'FORBIDDEN');
    }

    // 4. Atomic Rotation & Concurrency Protection
    if (usingMemoryFallback) {
      if (storedToken.isRevoked) {
        throw new AppError('Concurrent token refresh detected. Session has been revoked.', 401, 'CONCURRENT_REFRESH_REVOKED');
      }
      storedToken.isRevoked = true;
      storedToken.revokedAt = new Date();
      inMemoryAdminRefreshTokens.set(tokenHash, storedToken);
    } else {
      try {
        const updateResult = await prisma.refreshToken.updateMany({
          where: { id: storedToken.id, isRevoked: false },
          data: { isRevoked: true, revokedAt: new Date() },
        });

        if (updateResult.count !== 1) {
          logger.warn(
            { familyId: storedToken.familyId, adminId: storedToken.userId },
            '[SecurityAlert] Concurrent admin refresh token consumption detected.'
          );
          throw new AppError('Concurrent token refresh detected. Session has been revoked.', 401, 'CONCURRENT_REFRESH_REVOKED');
        }
      } catch (err: any) {
        if (err instanceof AppError) throw err;
        if (!isDbConnectionError(err)) {
          logger.error({ err }, '[AdminAuthService] Database error during token rotation');
          throw new AppError('Authentication service temporarily unavailable.', 503, 'SERVICE_UNAVAILABLE');
        }
      }
    }

    // 5. Create new rotated refresh token with SAME familyId
    const newRawRefreshToken = await this.createRefreshToken(
      admin.id,
      admin.role,
      storedToken.familyId,
      ipAddress || storedToken.ipAddress,
      userAgent || storedToken.userAgent
    );

    // 6. Generate new access token
    const newAccessToken = jwt.sign(
      {
        sub: admin.id,
        role: admin.role,
        email: admin.email,
        sessionId: storedToken.familyId,
        permissions: SUPER_ADMIN_PERMISSIONS,
      },
      env.JWT_ACCESS_SECRET,
      { expiresIn: (env.ACCESS_TOKEN_EXPIRY || '15m') as any }
    );

    // 7. Audit log
    await auditService.record({
      actorId: admin.id,
      actorType: 'ADMIN',
      action: 'ADMIN_TOKEN_REFRESH_SUCCESS',
      entityType: 'AdminUser',
      entityId: admin.id,
      ipAddress,
      userAgent,
      metadata: { email: admin.email, role: admin.role },
    });

    return {
      token: newAccessToken,
      refreshToken: newRawRefreshToken,
      user: {
        id: admin.id,
        name: admin.fullName,
        email: admin.email,
        role: admin.role,
        department: admin.department || 'Executive Operations',
        avatarUrl: admin.avatarUrl || '/branding/kings-taxi-monogram.png',
        phone: admin.phoneNumber || undefined,
        status: admin.accountStatus,
        permissions: SUPER_ADMIN_PERMISSIONS,
        lastLoginAt: admin.lastLoginAt ? new Date(admin.lastLoginAt).toISOString() : new Date().toISOString(),
        createdAt: new Date(admin.createdAt).toISOString(),
      },
    };
  }

  public async isSessionActive(
    adminId: string,
    sessionId: string,
    role: UserRoleType
  ): Promise<boolean> {
    if (
      typeof adminId !== 'string' ||
      adminId.length === 0 ||
      typeof sessionId !== 'string' ||
      sessionId.length === 0 ||
      (role !== UserRoleType.ADMIN && role !== UserRoleType.SUPER_ADMIN)
    ) {
      return false;
    }

    const now = new Date();
    if (env.NODE_ENV === 'test') {
      const session = Array.from(inMemoryAdminRefreshTokens.values()).find(
        (token) =>
          token.familyId === sessionId &&
          token.userId === adminId &&
          token.adminId === adminId &&
          token.userType === role &&
          !token.isRevoked &&
          token.expiresAt > now
      );
      const admin = Array.from(inMemoryAdmins.values()).find(
        (candidate) =>
          candidate.id === adminId &&
          candidate.role === role &&
          candidate.accountStatus === AccountStatus.ACTIVE
      );
      return Boolean(session && admin);
    }

    try {
      const session = await prisma.refreshToken.findFirst({
        where: {
          familyId: sessionId,
          userId: adminId,
          adminId,
          userType: role,
          isRevoked: false,
          expiresAt: { gt: now },
        },
        select: {
          userId: true,
          adminId: true,
          userType: true,
          familyId: true,
          expiresAt: true,
          isRevoked: true,
          admin: {
            select: {
              id: true,
              role: true,
              accountStatus: true,
            },
          },
        },
      });

      return Boolean(
        session &&
          !session.isRevoked &&
          session.expiresAt > now &&
          session.userId === adminId &&
          session.adminId === adminId &&
          session.familyId === sessionId &&
          session.userType === role &&
          session.admin &&
          session.admin.id === adminId &&
          session.admin.role === role &&
          session.admin.accountStatus === AccountStatus.ACTIVE
      );
    } catch (err) {
      logger.error({ err, adminId, sessionId }, '[AdminAuthService] Failed to validate administrator session');
      throw new AppError('Authentication service temporarily unavailable.', 503, 'SERVICE_UNAVAILABLE');
    }
  }

  /**
   * Revoke active administrator session on logout
   */
  public async logout(rawRefreshToken?: string, adminId?: string, sessionId?: string) {
    const revokedAt = new Date();

    if (env.NODE_ENV === 'test') {
      let familyToRevoke = sessionId;
      let targetAdminId = adminId;
      if (rawRefreshToken) {
        const tokenHash = crypto.createHash('sha256').update(rawRefreshToken).digest('hex');
        const token = inMemoryAdminRefreshTokens.get(tokenHash);
        if (token) {
          if (
            !token.adminId ||
            (adminId && token.adminId !== adminId) ||
            (sessionId && token.familyId !== sessionId)
          ) {
            throw new AppError('Administrator session is invalid.', 401, 'INVALID_REFRESH_TOKEN');
          }
          familyToRevoke = token.familyId;
          targetAdminId = token.adminId;
        }
      }

      if (familyToRevoke && !targetAdminId) {
        throw new AppError('Administrator identity is required to revoke a session.', 401, 'INVALID_REFRESH_TOKEN');
      }

      for (const [hash, token] of inMemoryAdminRefreshTokens.entries()) {
        if (
          token.adminId === targetAdminId &&
          (token.userType === UserRoleType.ADMIN || token.userType === UserRoleType.SUPER_ADMIN)
        ) {
          if (
            (familyToRevoke && token.familyId === familyToRevoke) ||
            (!familyToRevoke && !rawRefreshToken && !sessionId && targetAdminId)
          ) {
            inMemoryAdminRefreshTokens.set(hash, { ...token, isRevoked: true, revokedAt });
          }
        }
      }
      return { loggedOut: true };
    }

    try {
      let familyToRevoke = sessionId;
      let targetAdminId = adminId;
      if (rawRefreshToken) {
        const tokenHash = crypto.createHash('sha256').update(rawRefreshToken).digest('hex');
        const token = await prisma.refreshToken.findUnique({
          where: { tokenHash },
          select: { familyId: true, adminId: true, userType: true },
        });
        if (token) {
          if (
            (token.userType !== UserRoleType.ADMIN && token.userType !== UserRoleType.SUPER_ADMIN) ||
            !token.adminId ||
            (adminId && token.adminId !== adminId) ||
            (sessionId && token.familyId !== sessionId)
          ) {
            throw new AppError('Administrator session is invalid.', 401, 'INVALID_REFRESH_TOKEN');
          }
          familyToRevoke = token.familyId;
          targetAdminId = token.adminId;
        }
      }

      if (familyToRevoke) {
        if (!targetAdminId) {
          throw new AppError('Administrator identity is required to revoke a session.', 401, 'INVALID_REFRESH_TOKEN');
        }
        await prisma.refreshToken.updateMany({
          where: {
            familyId: familyToRevoke,
            adminId: targetAdminId,
            userId: targetAdminId,
            userType: { in: [UserRoleType.ADMIN, UserRoleType.SUPER_ADMIN] },
            isRevoked: false,
          },
          data: { isRevoked: true, revokedAt },
        });
      } else if (targetAdminId && !rawRefreshToken && !sessionId) {
        await prisma.refreshToken.updateMany({
          where: {
            adminId: targetAdminId,
            userId: targetAdminId,
            userType: { in: [UserRoleType.ADMIN, UserRoleType.SUPER_ADMIN] },
            isRevoked: false,
          },
          data: { isRevoked: true, revokedAt },
        });
      }
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
      logger.error({ err, adminId, sessionId }, '[AdminAuthService] Failed to revoke administrator session');
      throw new AppError('Authentication service temporarily unavailable.', 503, 'SERVICE_UNAVAILABLE');
    }

    return { loggedOut: true };
  }

  /**
   * Normal administrative password change (Settings)
   */
  public async changePassword(params: {
    adminId: string;
    currentPassword: string;
    newPassword: string;
    ipAddress?: string;
    userAgent?: string;
  }) {
    if (!params.newPassword || params.newPassword.length < 8) {
      throw new AppError('New password must be at least 8 characters long.', 400, 'WEAK_PASSWORD');
    }

    if (params.newPassword === params.currentPassword) {
      throw new AppError('New password must be different from current password.', 400, 'SAME_PASSWORD');
    }

    let admin: AdminUserRecord | null = null;

    try {
      const dbAdmin = await prisma.adminUser.findUnique({
        where: { id: params.adminId },
      });
      if (dbAdmin) admin = dbAdmin as AdminUserRecord;
    } catch {
      // Fallback
    }

    if (!admin) {
      for (const a of inMemoryAdmins.values()) {
        if (a.id === params.adminId) {
          admin = a;
          break;
        }
      }
    }

    if (!admin) {
      throw new AppError('Administrator account not found.', 404, 'NOT_FOUND');
    }

    let isValid = false;
    if (admin.passwordHash.includes(':')) {
      const [hash, salt] = admin.passwordHash.split(':');
      isValid = await verifyPasswordAsync(params.currentPassword, hash, salt);
    } else if (admin.passwordSalt) {
      isValid = await verifyPasswordAsync(params.currentPassword, admin.passwordHash, admin.passwordSalt);
    }

    if (!isValid) {
      throw new AppError('Current password is incorrect.', 400, 'INVALID_CURRENT_PASSWORD');
    }

    const newSalt = crypto.randomBytes(16).toString('hex');
    const newHash = await hashPasswordAsync(params.newPassword, newSalt);
    const combinedHash = `${newHash}:${newSalt}`;

    admin.passwordHash = combinedHash;
    admin.passwordSalt = newSalt;
    admin.mustChangePassword = false;
    admin.updatedAt = new Date();

    try {
      await prisma.adminUser.update({
        where: { id: admin.id },
        data: {
          passwordHash: combinedHash,
          passwordSalt: newSalt,
          mustChangePassword: false,
        },
      });
    } catch {
      // Non-blocking in fallback mode
    }

    inMemoryAdmins.set(admin.email.toLowerCase(), admin);

    await auditService.record({
      actorId: admin.id,
      actorType: 'ADMIN',
      action: 'ADMIN_PASSWORD_CHANGED',
      entityType: 'AdminUser',
      entityId: admin.id,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      metadata: { email: admin.email },
    });

    return {
      success: true,
      message: 'Your administrator password has been updated successfully.',
    };
  }

  // ============================================================================
  // FORGOT PASSWORD — EMAIL OTP WORKFLOW
  // ============================================================================

  /**
   * 1. Initiate Forgot Password: Validates email, generates 6-digit OTP, stores secure hash, sends email
   */
  public async initiatePasswordReset(params: {
    email: string;
    ipAddress?: string;
    userAgent?: string;
  }) {
    const cleanEmail = params.email.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(cleanEmail)) {
      throw new AppError('Please provide a valid email address.', 400, 'INVALID_EMAIL');
    }

    // Generic response to return (prevents account enumeration)
    const genericResponse = {
      success: true,
      message: 'If an administrator account is registered with this email, a six-digit verification code has been dispatched.',
      email: maskEmail(cleanEmail),
      expiresInSeconds: 300,
      resendCooldownSeconds: 60,
    };

    // Test fixtures stay isolated from the database; production reset flows require persistence.
    let admin: AdminUserRecord | null = null;
    if (env.NODE_ENV === 'test') {
      admin = inMemoryAdmins.get(cleanEmail) || null;
    } else {
      try {
        const dbAdmin = await prisma.adminUser.findUnique({
          where: { email: cleanEmail },
        });
        if (dbAdmin) admin = dbAdmin as AdminUserRecord;
      } catch (err) {
        logger.error(
          { errorCode: (err as { code?: string })?.code },
          '[AdminAuthService] Could not look up administrator for password reset'
        );
        throw new AppError('Unable to process the password reset request right now. Please try again later.', 503, 'PASSWORD_RESET_UNAVAILABLE');
      }
    }

    // If administrator not found or inactive, return generic success without revealing absence
    if (!admin || admin.accountStatus !== AccountStatus.ACTIVE) {
      logger.info({ email: maskEmail(cleanEmail) }, '[AdminAuthService] Password reset requested for nonexistent or inactive admin');
      return genericResponse;
    }

    const now = new Date();

    if (env.NODE_ENV !== 'test') {
      try {
        const activeDbReset = await prisma.adminPasswordReset.findFirst({
          where: {
            adminUserId: admin.id,
            isConsumed: false,
            resendCooldownUntil: { gt: now },
          },
          orderBy: { createdAt: 'desc' },
        });
        if (activeDbReset) {
          const remainingSeconds = Math.ceil((activeDbReset.resendCooldownUntil.getTime() - now.getTime()) / 1000);
          if (remainingSeconds > 0) {
            throw new AppError(`Please wait ${remainingSeconds}s before requesting a new verification code.`, 429, 'COOLDOWN_ACTIVE');
          }
        }
      } catch (err) {
        if (err instanceof AppError) throw err;
        logger.error(
          { errorCode: (err as { code?: string })?.code },
          '[AdminAuthService] Could not check password reset cooldown'
        );
        throw new AppError('Unable to process the password reset request right now. Please try again later.', 503, 'PASSWORD_RESET_UNAVAILABLE');
      }
    }

    if (env.NODE_ENV === 'test') {
      const existingReset = inMemoryResets.get(cleanEmail);
      if (existingReset && !existingReset.isConsumed && now.getTime() < existingReset.resendCooldownUntil.getTime()) {
        const remainingSeconds = Math.ceil((existingReset.resendCooldownUntil.getTime() - now.getTime()) / 1000);
        throw new AppError(`Please wait ${remainingSeconds}s before requesting a new verification code.`, 429, 'COOLDOWN_ACTIVE');
      }
    }

    // Generate cryptographically secure 6-digit OTP preserving leading zero string representation
    const rawOtp = crypto.randomInt(0, 1000000).toString().padStart(6, '0');
    const salt = crypto.randomBytes(16).toString('hex');
    const otpHash = await hashPasswordAsync(rawOtp, salt);

    const ttlSeconds = 300; // 5 minutes
    const cooldownSeconds = 60; // 60s cooldown
    const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);
    const resendCooldownUntil = new Date(now.getTime() + cooldownSeconds * 1000);
    const resetId = crypto.randomUUID();

    let dbRecordCreated: { id: string } | null = null;
    if (env.NODE_ENV !== 'test') {
      try {
        await prisma.adminPasswordReset.updateMany({
          where: { adminUserId: admin.id, isConsumed: false },
          data: { isConsumed: true, consumedAt: now },
        });
        dbRecordCreated = await prisma.adminPasswordReset.create({
          data: {
            id: resetId,
            adminUserId: admin.id,
            email: cleanEmail,
            otpHash,
            salt,
            expiresAt,
            maxAttempts: 5,
            resendCooldownUntil,
            ipAddress: params.ipAddress,
            userAgent: params.userAgent,
          },
        });
      } catch (err) {
        logger.error(
          { errorCode: (err as { code?: string })?.code },
          '[AdminAuthService] Could not persist administrator password reset'
        );
        throw new AppError('Unable to process the password reset request right now. Please try again later.', 503, 'PASSWORD_RESET_UNAVAILABLE');
      }
    }

    const resetData: AdminResetSessionData = {
      id: dbRecordCreated?.id || resetId,
      adminUserId: admin.id,
      email: cleanEmail,
      otpHash,
      salt,
      expiresAt,
      attempts: 0,
      maxAttempts: 5,
      resendCooldownUntil,
      isVerified: false,
      isConsumed: false,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      createdAt: now,
      updatedAt: now,
    };

    if (env.NODE_ENV === 'test') {
      inMemoryResets.set(cleanEmail, resetData);
    }

    // Send email using existing email infrastructure
    const delivery = await EmailService.getInstance().sendAdminPasswordResetOtpEmail(
      admin.email,
      rawOtp,
      admin.fullName
    );

    if (!delivery.accepted) {
      if (!delivery.uncertain) {
        if (env.NODE_ENV === 'test') {
          inMemoryResets.delete(cleanEmail);
        } else {
          await prisma.adminPasswordReset.update({
            where: { id: resetData.id },
            data: { isConsumed: true, consumedAt: new Date() },
          }).catch((err) => {
            logger.error(
              { errorCode: (err as { code?: string })?.code },
              '[AdminAuthService] Could not invalidate reset after definitive email rejection'
            );
          });
        }
      }
      logger.error(
        { email: maskEmail(cleanEmail), uncertain: delivery.uncertain, provider: delivery.provider },
        '[AdminAuthService] Password reset email was not accepted'
      );
      throw new AppError('Unable to deliver the verification email right now. Please try again later.', 503, 'PASSWORD_RESET_DELIVERY_FAILED');
    }

    // Record audit log
    await auditService.record({
      actorId: admin.id,
      actorType: 'ADMIN',
      action: 'ADMIN_PASSWORD_RESET_REQUESTED',
      entityType: 'AdminUser',
      entityId: admin.id,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      metadata: { email: maskEmail(cleanEmail) },
    });

    return {
      ...genericResponse,
      ...(env.NODE_ENV === 'test' ? { devOtp: rawOtp } : {}),
    };
  }

  /**
   * 2. Resend Reset OTP
   */
  public async resendPasswordResetOtp(params: {
    email: string;
    ipAddress?: string;
    userAgent?: string;
  }) {
    return this.initiatePasswordReset(params);
  }

  /**
   * Test-only helper to fast-forward cooldowns in unit tests
   */
  public clearResetCooldownForTesting(email: string) {
    if (env.NODE_ENV === 'test') {
      const reset = inMemoryResets.get(email.toLowerCase());
      if (reset) {
        reset.resendCooldownUntil = new Date(Date.now() - 1000);
      }
    }
  }

  /**
   * 3. Verify Reset OTP: Verifies the 6-digit OTP, issues short-lived single-use reset authorization token
   */
  public async verifyPasswordResetOtp(params: {
    email: string;
    otp: string;
    ipAddress?: string;
    userAgent?: string;
  }) {
    const cleanEmail = params.email.trim().toLowerCase();
    const cleanOtp = String(params.otp || '').trim();

    if (!cleanOtp || cleanOtp.length !== 6 || !/^\d{6}$/.test(cleanOtp)) {
      throw new AppError('Please enter a valid 6-digit verification code.', 400, 'INVALID_OTP');
    }

    const now = new Date();
    let resetSession: AdminResetSessionData | null = null;

    if (env.NODE_ENV === 'test') {
      resetSession = inMemoryResets.get(cleanEmail) || null;
    } else {
      try {
        const dbReset = await prisma.adminPasswordReset.findFirst({
          where: {
            email: cleanEmail,
            isConsumed: false,
            isVerified: false,
            expiresAt: { gte: now },
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        });
        if (dbReset) resetSession = dbReset as AdminResetSessionData;
      } catch (err) {
        logger.error(
          { errorCode: (err as { code?: string })?.code },
          '[AdminAuthService] Could not load persisted password reset session'
        );
        throw new AppError('Unable to verify the code right now. Please try again later.', 503, 'PASSWORD_RESET_UNAVAILABLE');
      }
    }

    // Safe diagnostic logging (No secret data or plaintext OTPs logged)
    logger.info(
      {
        action: 'VERIFY_RESET_OTP_RECEIVED',
        email: maskEmail(cleanEmail),
        otpLength: cleanOtp.length,
        hasMatchingRecord: !!resetSession,
        sessionSource: resetSession ? (env.NODE_ENV === 'test' ? 'test-memory' : 'database') : 'none',
      },
      '[AdminAuthService] OTP verification request received'
    );

    if (!resetSession || resetSession.isConsumed) {
      logger.warn(
        { action: 'VERIFY_RESET_OTP_NO_SESSION', email: maskEmail(cleanEmail) },
        '[AdminAuthService] Password recovery session not found or already consumed'
      );
      throw new AppError('Password recovery session expired or not found. Please request a new code.', 404, 'SESSION_NOT_FOUND');
    }

    if (now > new Date(resetSession.expiresAt)) {
      logger.warn(
        { action: 'VERIFY_RESET_OTP_EXPIRED', email: maskEmail(cleanEmail) },
        '[AdminAuthService] Password recovery session expired'
      );
      throw new AppError('Verification code has expired. Please request a new code.', 400, 'OTP_EXPIRED');
    }

    if (resetSession.attempts >= resetSession.maxAttempts) {
      if (env.NODE_ENV === 'test') {
        inMemoryResets.delete(cleanEmail);
      } else {
        await prisma.adminPasswordReset.update({
          where: { id: resetSession.id },
          data: { isConsumed: true, consumedAt: now },
        }).catch((err) => {
          logger.error(
            { errorCode: (err as { code?: string })?.code },
            '[AdminAuthService] Could not consume exhausted password reset session'
          );
        });
      }
      logger.warn(
        { action: 'VERIFY_RESET_OTP_MAX_ATTEMPTS', email: maskEmail(cleanEmail) },
        '[AdminAuthService] Maximum OTP verification attempts exceeded'
      );
      throw new AppError('Maximum verification attempts exceeded. Please restart password recovery.', 429, 'MAX_ATTEMPTS_EXCEEDED');
    }

    const attemptsBeforeVerification = resetSession.attempts;
    if (env.NODE_ENV !== 'test') {
      try {
        const attemptUpdate = await prisma.adminPasswordReset.updateMany({
          where: {
            id: resetSession.id,
            attempts: attemptsBeforeVerification,
            isConsumed: false,
            isVerified: false,
            expiresAt: { gt: now },
          },
          data: { attempts: { increment: 1 } },
        });
        if (attemptUpdate.count !== 1) {
          throw new AppError('Password recovery session is no longer active. Please request a new code.', 409, 'SESSION_NOT_ACTIVE');
        }
      } catch (err) {
        if (err instanceof AppError) throw err;
        logger.error(
          { errorCode: (err as { code?: string })?.code },
          '[AdminAuthService] Could not persist OTP verification attempt'
        );
        throw new AppError('Unable to verify the code right now. Please try again later.', 503, 'PASSWORD_RESET_UNAVAILABLE');
      }
    }
    resetSession.attempts = attemptsBeforeVerification + 1;

    // Decompose hash and salt (supports both pure hash with separate salt column, and composite hash:salt)
    const saltToUse = resetSession.salt || (resetSession.otpHash.includes(':') ? resetSession.otpHash.split(':')[1] : '');
    const hashToUse = resetSession.otpHash.includes(':') ? resetSession.otpHash.split(':')[0] : resetSession.otpHash;

    let isMatch = false;
    if (hashToUse && saltToUse) {
      isMatch = await verifyPasswordAsync(cleanOtp, hashToUse, saltToUse);
    }

    if (!isMatch) {
      if (resetSession.attempts >= resetSession.maxAttempts) {
        if (env.NODE_ENV === 'test') {
          inMemoryResets.delete(cleanEmail);
        } else {
          await prisma.adminPasswordReset.update({
            where: { id: resetSession.id },
            data: { isConsumed: true, consumedAt: new Date() },
          }).catch((err) => {
            logger.error(
              { errorCode: (err as { code?: string })?.code },
              '[AdminAuthService] Could not consume exhausted password reset session'
            );
          });
        }
        logger.warn(
          { action: 'VERIFY_RESET_OTP_MAX_ATTEMPTS', email: maskEmail(cleanEmail) },
          '[AdminAuthService] Maximum OTP verification attempts reached'
        );
        throw new AppError('Maximum verification attempts exceeded. Please restart password recovery.', 429, 'MAX_ATTEMPTS_EXCEEDED');
      }

      const remaining = resetSession.maxAttempts - resetSession.attempts;
      logger.warn(
        {
          action: 'VERIFY_RESET_OTP_MISMATCH',
          email: maskEmail(cleanEmail),
          attemptsUsed: resetSession.attempts,
          remainingAttempts: remaining,
        },
        '[AdminAuthService] OTP verification failed: code mismatch'
      );

      throw new AppError(`Invalid verification code. ${remaining} attempt(s) remaining.`, 400, 'INVALID_OTP');
    }

    // OTP matched: Generate short-lived single-use reset authorization token (15 mins)
    const resetToken = `adm_rst_${Date.now()}_${crypto.randomBytes(32).toString('base64url')}`;
    const tokenSalt = crypto.randomBytes(16).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(resetToken + tokenSalt).digest('hex');
    const resetTokenHash = `${tokenHash}:${tokenSalt}`;
    const resetTokenExpiresAt = new Date(Date.now() + 15 * 60 * 1000);

    const verifiedAt = new Date();
    if (env.NODE_ENV !== 'test') {
      try {
        const verificationUpdate = await prisma.adminPasswordReset.updateMany({
          where: {
            id: resetSession.id,
            otpHash: resetSession.otpHash,
            attempts: resetSession.attempts,
            isConsumed: false,
            isVerified: false,
            expiresAt: { gt: verifiedAt },
          },
          data: {
            isVerified: true,
            verifiedAt,
            resetTokenHash,
            resetTokenExpiresAt,
            otpHash: '',
          },
        });
        if (verificationUpdate.count !== 1) {
          throw new AppError('Password recovery session is no longer active. Please request a new code.', 409, 'SESSION_NOT_ACTIVE');
        }
      } catch (err) {
        if (err instanceof AppError) throw err;
        logger.error(
          { errorCode: (err as { code?: string })?.code },
          '[AdminAuthService] Could not persist successful OTP verification'
        );
        throw new AppError('Unable to verify the code right now. Please try again later.', 503, 'PASSWORD_RESET_UNAVAILABLE');
      }
    }

    resetSession.isVerified = true;
    resetSession.verifiedAt = verifiedAt;
    resetSession.resetTokenHash = resetTokenHash;
    resetSession.resetTokenExpiresAt = resetTokenExpiresAt;
    resetSession.otpHash = '';
    if (env.NODE_ENV === 'test') {
      inMemoryResets.set(cleanEmail, resetSession);
    }

    logger.info(
      {
        action: 'VERIFY_RESET_OTP_SUCCESS',
        email: maskEmail(cleanEmail),
        attemptsUsed: resetSession.attempts,
      },
      '[AdminAuthService] OTP verified successfully; issued reset authorization token'
    );

    await auditService.record({
      actorId: resetSession.adminUserId,
      actorType: 'ADMIN',
      action: 'ADMIN_PASSWORD_RESET_OTP_VERIFIED',
      entityType: 'AdminUser',
      entityId: resetSession.adminUserId,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      metadata: { email: cleanEmail },
    });

    return {
      success: true,
      message: 'Verification code verified successfully. You may now set a new password.',
      resetToken,
    };
  }

  /**
   * 4. Secure Password Reset with Token: Validates reset token and sets new password
   */
  public async resetPasswordWithToken(params: {
    email: string;
    resetToken: string;
    newPassword: string;
    ipAddress?: string;
    userAgent?: string;
  }) {
    const cleanEmail = params.email.trim().toLowerCase();
    const { resetToken, newPassword } = params;

    if (!newPassword || newPassword.length < 8) {
      throw new AppError('Password must be at least 8 characters long.', 400, 'WEAK_PASSWORD');
    }
    if (!/[A-Z]/.test(newPassword)) {
      throw new AppError('Password must contain at least one uppercase letter.', 400, 'WEAK_PASSWORD');
    }
    if (!/[a-z]/.test(newPassword)) {
      throw new AppError('Password must contain at least one lowercase letter.', 400, 'WEAK_PASSWORD');
    }
    if (!/[0-9]/.test(newPassword)) {
      throw new AppError('Password must contain at least one numeric digit.', 400, 'WEAK_PASSWORD');
    }

    let resetSession: AdminResetSessionData | null = null;
    if (env.NODE_ENV === 'test') {
      resetSession = inMemoryResets.get(cleanEmail) || null;
    } else {
      try {
        const dbReset = await prisma.adminPasswordReset.findFirst({
          where: {
            email: cleanEmail,
            isVerified: true,
            isConsumed: false,
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        });
        if (dbReset) resetSession = dbReset as AdminResetSessionData;
      } catch (err) {
        logger.error(
          { errorCode: (err as { code?: string })?.code },
          '[AdminAuthService] Could not load verified password reset session'
        );
        throw new AppError('Unable to reset the password right now. Please try again later.', 503, 'PASSWORD_RESET_UNAVAILABLE');
      }
    }

    if (!resetSession || !resetSession.isVerified || resetSession.isConsumed) {
      throw new AppError('Invalid or unverified password reset session. Please verify your OTP code first.', 400, 'INVALID_RESET_SESSION');
    }

    if (!resetSession.resetTokenExpiresAt || new Date() > new Date(resetSession.resetTokenExpiresAt)) {
      throw new AppError('Password reset authorization token has expired. Please restart recovery.', 400, 'RESET_TOKEN_EXPIRED');
    }

    // Validate reset token hash
    if (
      !resetSession.resetTokenHash ||
      !resetSession.resetTokenHash.includes(':') ||
      !resetToken ||
      resetToken.length > 256
    ) {
      throw new AppError('Invalid reset authorization token.', 400, 'INVALID_RESET_TOKEN');
    }

    const [storedHash, tokenSalt] = resetSession.resetTokenHash.split(':');
    if (!/^[a-f0-9]{64}$/i.test(storedHash) || !/^[a-f0-9]{32}$/i.test(tokenSalt)) {
      throw new AppError('Invalid reset authorization token.', 400, 'INVALID_RESET_TOKEN');
    }
    const computedHash = crypto.createHash('sha256').update(resetToken + tokenSalt).digest('hex');

    if (
      computedHash.length !== storedHash.length ||
      !crypto.timingSafeEqual(Buffer.from(computedHash, 'hex'), Buffer.from(storedHash, 'hex'))
    ) {
      throw new AppError('Invalid or expired reset authorization token.', 400, 'INVALID_RESET_TOKEN');
    }

    // Locate administrator
    let admin: AdminUserRecord | null = null;
    if (env.NODE_ENV === 'test') {
      admin = inMemoryAdmins.get(cleanEmail) || null;
    } else {
      try {
        const dbAdmin = await prisma.adminUser.findUnique({
          where: { email: cleanEmail },
        });
        if (dbAdmin) admin = dbAdmin as AdminUserRecord;
      } catch (err) {
        logger.error(
          { errorCode: (err as { code?: string })?.code },
          '[AdminAuthService] Could not load administrator for password reset'
        );
        throw new AppError('Unable to reset the password right now. Please try again later.', 503, 'PASSWORD_RESET_UNAVAILABLE');
      }
    }

    if (!admin) {
      throw new AppError('Administrator account not found.', 404, 'NOT_FOUND');
    }
    if (admin.id !== resetSession.adminUserId || admin.accountStatus !== AccountStatus.ACTIVE) {
      throw new AppError('Invalid or unverified password reset session. Please verify your OTP code first.', 400, 'INVALID_RESET_SESSION');
    }

    // Hash new password using scrypt
    const newSalt = crypto.randomBytes(16).toString('hex');
    const newHash = await hashPasswordAsync(newPassword, newSalt);
    const combinedHash = `${newHash}:${newSalt}`;

    const resetAt = new Date();
    if (env.NODE_ENV !== 'test') {
      try {
        await prisma.$transaction(async (transaction) => {
          const consumedReset = await transaction.adminPasswordReset.updateMany({
            where: {
              id: resetSession.id,
              adminUserId: admin.id,
              email: cleanEmail,
              isVerified: true,
              isConsumed: false,
              resetTokenHash: resetSession.resetTokenHash,
              resetTokenExpiresAt: { gt: resetAt },
            },
            data: { isConsumed: true, consumedAt: resetAt },
          });
          if (consumedReset.count !== 1) {
            throw new AppError('Invalid or expired reset authorization token.', 400, 'INVALID_RESET_TOKEN');
          }

          await transaction.adminUser.update({
            where: { id: admin.id },
            data: {
              passwordHash: combinedHash,
              passwordSalt: newSalt,
              mustChangePassword: false,
            },
          });
          await transaction.refreshToken.updateMany({
            where: { adminId: admin.id, isRevoked: false },
            data: { isRevoked: true, revokedAt: resetAt },
          });
        });
      } catch (err) {
        if (err instanceof AppError) throw err;
        logger.error(
          { errorCode: (err as { code?: string })?.code },
          '[AdminAuthService] Could not complete password reset transaction'
        );
        throw new AppError('Unable to reset the password right now. Please try again later.', 503, 'PASSWORD_RESET_UNAVAILABLE');
      }
    }

    if (env.NODE_ENV === 'test') {
      admin.passwordHash = combinedHash;
      admin.passwordSalt = newSalt;
      admin.mustChangePassword = false;
      admin.updatedAt = resetAt;
      inMemoryAdmins.set(cleanEmail, admin);
    }

    resetSession.isConsumed = true;
    resetSession.consumedAt = resetAt;
    if (env.NODE_ENV === 'test') {
      inMemoryResets.delete(cleanEmail);
    }
    for (const [hash, token] of inMemoryAdminRefreshTokens.entries()) {
      if (token.adminId === admin.id && !token.isRevoked) {
        inMemoryAdminRefreshTokens.set(hash, { ...token, isRevoked: true, revokedAt: resetAt });
      }
    }

    // Record audit log
    await auditService.record({
      actorId: admin.id,
      actorType: 'ADMIN',
      action: 'ADMIN_PASSWORD_RESET_SUCCESS',
      entityType: 'AdminUser',
      entityId: admin.id,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      metadata: {
        email: maskEmail(cleanEmail),
        sessionsInvalidated: true,
      },
    });

    return {
      success: true,
      message: 'Your administrator password has been reset successfully. Please log in with your new password.',
    };
  }

  public async getProfile(adminId: string) {
    let admin: AdminUserRecord | null = null;
    try {
      const dbAdmin = await prisma.adminUser.findUnique({
        where: { id: adminId },
      });
      if (dbAdmin) admin = dbAdmin as AdminUserRecord;
    } catch {
      // Fallback
    }

    if (!admin) {
      for (const a of inMemoryAdmins.values()) {
        if (a.id === adminId) {
          admin = a;
          break;
        }
      }
    }

    if (!admin) {
      throw new AppError('Administrator not found.', 404, 'NOT_FOUND');
    }

    return {
      id: admin.id,
      name: admin.fullName,
      email: admin.email,
      role: admin.role,
      department: admin.department || 'Executive Operations',
      avatarUrl: admin.avatarUrl || '/branding/kings-taxi-monogram.png',
      phone: admin.phoneNumber || undefined,
      status: admin.accountStatus,
      mustChangePassword: false,
      permissions: SUPER_ADMIN_PERMISSIONS,
      lastLoginAt: admin.lastLoginAt ? admin.lastLoginAt.toISOString() : undefined,
      createdAt: admin.createdAt.toISOString(),
    };
  }
}

export const adminAuthService = AdminAuthService.getInstance();
