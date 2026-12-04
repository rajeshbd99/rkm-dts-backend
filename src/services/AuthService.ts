import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { Types } from 'mongoose';
import { env } from '../config/env';
import { MembershipStatus, UserStatus } from '../constants/roles';
import { UnauthorizedError } from '../errors/AppError';
import { OrganizationMembershipModel } from '../models/OrganizationMembership.model';
import { RefreshTokenModel } from '../models/RefreshToken.model';
import { UserModel } from '../models/User.model';
import {
  generateOpaqueRefreshToken,
  hashRefreshToken,
  parseDurationMs,
  signAccessToken,
} from '../utils/jwt';
import { AuditLogService } from './AuditLogService';

export interface AuthMetadata {
  userAgent?: string;
  ipAddress?: string;
  correlationId?: string;
}

export interface AuthSessionResult {
  accessToken: string;
  refreshToken: string;
  user: {
    id: string;
    name: string;
    email: string;
    phone?: string;
    platformRole: string;
    preferredLanguage: 'bn' | 'en';
  };
  memberships: Array<{
    orgId: string;
    organizationCode: string;
    nameBn: string;
    nameEn: string;
    orgStatus: string;
    role: string;
    permissions: string[];
  }>;
}

export class AuthService {
  private static readonly REFRESH_TTL_MS = parseDurationMs(
    env.JWT_REFRESH_EXPIRES_IN,
    7 * 24 * 60 * 60 * 1000
  );

  private static async buildUserMemberships(userId: Types.ObjectId) {
    const memberships = await OrganizationMembershipModel.find({
      userId,
      status: MembershipStatus.ACTIVE,
    })
      .populate('orgId', 'organizationCode nameBn nameEn status')
      .lean()
      .exec();

    return memberships
      .filter((m) => m.orgId && typeof m.orgId === 'object')
      .map((m) => {
        const org = m.orgId as unknown as {
          _id: Types.ObjectId;
          organizationCode: string;
          nameBn: string;
          nameEn: string;
          status: string;
        };
        return {
          orgId: org._id.toString(),
          organizationCode: org.organizationCode,
          nameBn: org.nameBn,
          nameEn: org.nameEn,
          orgStatus: org.status,
          role: m.role,
          permissions: m.permissions,
        };
      });
  }

  static async login(
    email: string,
    password: string,
    meta: AuthMetadata
  ): Promise<AuthSessionResult> {
    const user = await UserModel.findOne({ email: email.toLowerCase().trim() })
      .select('+passwordHash')
      .exec();

    if (!user) {
      throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    if (user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedError('User account is not active', 'ACCOUNT_INACTIVE');
    }

    const passwordMatches = await bcrypt.compare(password, user.passwordHash);
    if (!passwordMatches) {
      throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const rawRefreshToken = generateOpaqueRefreshToken();
    const tokenHash = hashRefreshToken(rawRefreshToken);
    const familyId = crypto.randomUUID();

    await RefreshTokenModel.create({
      userId: user._id,
      tokenHash,
      familyId,
      expiresAt: new Date(Date.now() + this.REFRESH_TTL_MS),
      userAgent: meta.userAgent,
      ipAddress: meta.ipAddress,
    });

    user.lastLoginAt = new Date();
    await user.save();

    const accessToken = signAccessToken({
      sub: user._id.toString(),
      email: user.email,
      platformRole: user.platformRole,
    });

    const memberships = await this.buildUserMemberships(user._id);

    await AuditLogService.record({
      actorUid: user._id,
      actorRole: user.platformRole,
      action: 'AUTH_LOGIN',
      entityType: 'User',
      entityId: user._id.toString(),
      correlationId: meta.correlationId,
    });

    return {
      accessToken,
      refreshToken: rawRefreshToken,
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        phone: user.phone,
        platformRole: user.platformRole,
        preferredLanguage: user.preferredLanguage,
      },
      memberships,
    };
  }

  static async refresh(
    rawRefreshToken: string,
    meta: AuthMetadata
  ): Promise<AuthSessionResult> {
    const tokenHash = hashRefreshToken(rawRefreshToken);
    const existing = await RefreshTokenModel.findOne({ tokenHash }).exec();

    if (!existing) {
      throw new UnauthorizedError('Invalid refresh token', 'INVALID_REFRESH_TOKEN');
    }

    // Reuse detection: if an already-revoked token is presented, revoke the entire family
    if (existing.revokedAt) {
      await RefreshTokenModel.updateMany(
        { familyId: existing.familyId, revokedAt: null },
        { $set: { revokedAt: new Date(), revokedReason: 'REUSE_DETECTED' } }
      ).exec();

      await AuditLogService.record({
        actorUid: existing.userId,
        actorRole: 'UNKNOWN',
        action: 'REFRESH_TOKEN_REUSE_DETECTED',
        entityType: 'RefreshToken',
        entityId: existing._id.toString(),
        correlationId: meta.correlationId,
        reason: `Family ${existing.familyId} revoked due to token reuse`,
      });

      throw new UnauthorizedError(
        'Refresh token reuse detected; session revoked',
        'TOKEN_REUSE_DETECTED'
      );
    }

    if (existing.expiresAt.getTime() <= Date.now()) {
      existing.revokedAt = new Date();
      existing.revokedReason = 'EXPIRED';
      await existing.save();
      throw new UnauthorizedError('Refresh token expired', 'REFRESH_TOKEN_EXPIRED');
    }

    const user = await UserModel.findById(existing.userId).exec();
    if (!user || user.status !== UserStatus.ACTIVE) {
      existing.revokedAt = new Date();
      existing.revokedReason = 'ACCOUNT_INACTIVE';
      await existing.save();
      throw new UnauthorizedError('User account is not active', 'ACCOUNT_INACTIVE');
    }

    const nextRawRefreshToken = generateOpaqueRefreshToken();
    const nextTokenHash = hashRefreshToken(nextRawRefreshToken);

    existing.revokedAt = new Date();
    existing.revokedReason = 'ROTATED';
    existing.replacedByTokenHash = nextTokenHash;
    await existing.save();

    await RefreshTokenModel.create({
      userId: user._id,
      tokenHash: nextTokenHash,
      familyId: existing.familyId,
      expiresAt: new Date(Date.now() + this.REFRESH_TTL_MS),
      userAgent: meta.userAgent,
      ipAddress: meta.ipAddress,
    });

    const accessToken = signAccessToken({
      sub: user._id.toString(),
      email: user.email,
      platformRole: user.platformRole,
    });

    const memberships = await this.buildUserMemberships(user._id);

    return {
      accessToken,
      refreshToken: nextRawRefreshToken,
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        phone: user.phone,
        platformRole: user.platformRole,
        preferredLanguage: user.preferredLanguage,
      },
      memberships,
    };
  }

  static async logout(
    rawRefreshToken: string | undefined,
    actorUid: string | undefined,
    meta: AuthMetadata
  ): Promise<void> {
    if (rawRefreshToken) {
      const tokenHash = hashRefreshToken(rawRefreshToken);
      const tokenDoc = await RefreshTokenModel.findOne({ tokenHash }).exec();
      if (tokenDoc) {
        await RefreshTokenModel.updateMany(
          { familyId: tokenDoc.familyId, revokedAt: null },
          { $set: { revokedAt: new Date(), revokedReason: 'LOGOUT' } }
        ).exec();
      }
    }

    if (actorUid) {
      await AuditLogService.record({
        actorUid,
        actorRole: 'USER',
        action: 'AUTH_LOGOUT',
        entityType: 'User',
        entityId: actorUid,
        correlationId: meta.correlationId,
      });
    }
  }

  static async getMe(userId: string) {
    const user = await UserModel.findById(userId).exec();
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedError('User account is not active', 'ACCOUNT_INACTIVE');
    }

    const memberships = await this.buildUserMemberships(user._id);
    return {
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        phone: user.phone,
        platformRole: user.platformRole,
        preferredLanguage: user.preferredLanguage,
        lastLoginAt: user.lastLoginAt,
      },
      memberships,
    };
  }
}
