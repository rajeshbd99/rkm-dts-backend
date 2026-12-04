import bcrypt from 'bcryptjs';
import { Types } from 'mongoose';
import { z } from 'zod';
import { getDatabaseStatus } from '../config/database';
import {
  MembershipStatus,
  OrgRole,
  OrgStatus,
  PlatformRole,
  ROLE_DEFAULT_PERMISSIONS,
  UserStatus,
} from '../constants/roles';
import { ConflictError, NotFoundError, ValidationError } from '../errors/AppError';
import { OrganizationModel } from '../models/Organization.model';
import { OrganizationMembershipModel } from '../models/OrganizationMembership.model';
import { UserModel } from '../models/User.model';
import {
  createOrganizationSchema,
  updateOrganizationProfileSchema,
} from '../validators/organization.validator';
import { AuditLogService } from './AuditLogService';

type CreateOrgInput = z.infer<typeof createOrganizationSchema>;
type UpdateOrgProfileInput = z.infer<typeof updateOrganizationProfileSchema>;

export class OrganizationService {
  static async createOrganization(
    input: CreateOrgInput,
    developerUserId: string,
    correlationId?: string
  ) {
    const normalizedCode = input.organizationCode.toUpperCase();
    const existingOrg = await OrganizationModel.findOne({
      organizationCode: normalizedCode,
    }).exec();
    if (existingOrg) {
      throw new ConflictError(
        `Organization code ${normalizedCode} already exists`,
        'ORG_CODE_EXISTS'
      );
    }

    if (input.parentOrganizationId) {
      if (!Types.ObjectId.isValid(input.parentOrganizationId)) {
        throw new ValidationError('Invalid parentOrganizationId');
      }
      const parent = await OrganizationModel.findById(input.parentOrganizationId).exec();
      if (!parent) {
        throw new NotFoundError('Parent organization not found');
      }
    }

    const org = await OrganizationModel.create({
      organizationCode: normalizedCode,
      nameBn: input.nameBn,
      nameEn: input.nameEn,
      organizationType: input.organizationType,
      parentOrganizationId: input.parentOrganizationId
        ? new Types.ObjectId(input.parentOrganizationId)
        : null,
      status: input.status,
      profile: {
        address: input.profile?.address,
        phone: input.profile?.phone,
        email: input.profile?.email,
        timezone: 'Asia/Dhaka',
        currency: 'BDT',
      },
      createdBy: new Types.ObjectId(developerUserId),
    });

    const adminEmail = input.initialAdmin.email.toLowerCase().trim();
    let adminUser = await UserModel.findOne({ email: adminEmail }).exec();
    if (!adminUser) {
      const passwordHash = await bcrypt.hash(input.initialAdmin.password, 12);
      adminUser = await UserModel.create({
        name: input.initialAdmin.name,
        email: adminEmail,
        phone: input.initialAdmin.phone,
        passwordHash,
        platformRole: PlatformRole.USER,
        status: UserStatus.ACTIVE,
        preferredLanguage: 'bn',
      });
    }

    const membership = await OrganizationMembershipModel.create({
      orgId: org._id,
      userId: adminUser._id,
      role: OrgRole.ADMIN,
      permissions: ROLE_DEFAULT_PERMISSIONS[OrgRole.ADMIN],
      status: MembershipStatus.ACTIVE,
      createdBy: new Types.ObjectId(developerUserId),
    });

    await AuditLogService.record({
      orgId: org._id,
      actorUid: developerUserId,
      actorRole: PlatformRole.DEVELOPER,
      action: 'ORGANIZATION_CREATED',
      entityType: 'Organization',
      entityId: org._id.toString(),
      correlationId,
      afterSnapshot: {
        organizationCode: org.organizationCode,
        status: org.status,
        initialAdminUserId: adminUser._id.toString(),
      },
    });

    return {
      organization: org,
      initialAdmin: {
        userId: adminUser._id.toString(),
        email: adminUser.email,
        name: adminUser.name,
        membershipId: membership._id.toString(),
        role: membership.role,
      },
    };
  }

  static async listOrganizationsForDeveloper() {
    return OrganizationModel.find({})
      .select(
        'organizationCode nameBn nameEn organizationType parentOrganizationId status profile.timezone profile.currency createdAt updatedAt'
      )
      .sort({ createdAt: -1 })
      .lean()
      .exec();
  }

  static async updateOrganizationStatus(
    orgId: string,
    status: OrgStatus,
    reason: string,
    developerUserId: string,
    correlationId?: string
  ) {
    if (!Types.ObjectId.isValid(orgId)) {
      throw new ValidationError('Invalid organization ID');
    }

    const org = await OrganizationModel.findById(orgId).exec();
    if (!org) {
      throw new NotFoundError('Organization not found');
    }

    const previousStatus = org.status;
    org.status = status;
    await org.save();

    await AuditLogService.record({
      orgId: org._id,
      actorUid: developerUserId,
      actorRole: PlatformRole.DEVELOPER,
      action: 'ORGANIZATION_STATUS_UPDATED',
      entityType: 'Organization',
      entityId: org._id.toString(),
      reason,
      correlationId,
      beforeSnapshot: { status: previousStatus },
      afterSnapshot: { status },
    });

    return org;
  }

  static async getDeveloperTelemetry() {
    const [orgCounts, totalUsers, dbStatus] = await Promise.all([
      OrganizationModel.aggregate([
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]).exec(),
      UserModel.countDocuments({}).exec(),
      getDatabaseStatus(),
    ]);

    const statusCounts: Record<string, number> = {
      PENDING_SETUP: 0,
      ACTIVE: 0,
      SUSPENDED: 0,
      DEACTIVATED: 0,
    };
    for (const row of orgCounts) {
      if (typeof row._id === 'string') {
        statusCounts[row._id] = row.count as number;
      }
    }

    return {
      organizationsByStatus: statusCounts,
      totalUsers,
      uptimeSeconds: Math.floor(process.uptime()),
      database: dbStatus,
    };
  }

  static async getOrganizationById(orgId: Types.ObjectId) {
    const org = await OrganizationModel.findById(orgId).lean().exec();
    if (!org) {
      throw new NotFoundError('Organization not found');
    }
    return org;
  }

  static async updateOrganizationProfile(
    orgId: Types.ObjectId,
    input: UpdateOrgProfileInput,
    actorUid: string,
    actorRole: string,
    correlationId?: string
  ) {
    const org = await OrganizationModel.findById(orgId).exec();
    if (!org) {
      throw new NotFoundError('Organization not found');
    }

    const beforeSnapshot = {
      nameBn: org.nameBn,
      nameEn: org.nameEn,
      profile: org.profile,
      receiptSettings: org.receiptSettings,
      featureFlags: org.featureFlags,
      approvalThresholds: org.approvalThresholds,
    };

    if (input.nameBn !== undefined) org.nameBn = input.nameBn;
    if (input.nameEn !== undefined) org.nameEn = input.nameEn;
    if (input.profile) {
      org.profile = { ...org.profile, ...input.profile };
    }
    if (input.receiptSettings) {
      org.receiptSettings = { ...org.receiptSettings, ...input.receiptSettings };
    }
    if (input.featureFlags) {
      org.featureFlags = { ...org.featureFlags, ...input.featureFlags };
    }
    if (input.approvalThresholds) {
      org.approvalThresholds = {
        ...org.approvalThresholds,
        ...input.approvalThresholds,
      };
    }

    await org.save();

    await AuditLogService.record({
      orgId: org._id,
      actorUid,
      actorRole,
      action: 'ORGANIZATION_PROFILE_UPDATED',
      entityType: 'Organization',
      entityId: org._id.toString(),
      correlationId,
      beforeSnapshot,
      afterSnapshot: {
        nameBn: org.nameBn,
        nameEn: org.nameEn,
        profile: org.profile,
        receiptSettings: org.receiptSettings,
        featureFlags: org.featureFlags,
        approvalThresholds: org.approvalThresholds,
      },
    });

    return org;
  }
}
