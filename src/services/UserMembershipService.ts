import bcrypt from 'bcryptjs';
import { Types } from 'mongoose';
import { z } from 'zod';
import {
  MembershipStatus,
  OrgRole,
  PlatformRole,
  ROLE_DEFAULT_PERMISSIONS,
  UserStatus,
} from '../constants/roles';
import { ConflictError, NotFoundError, ValidationError } from '../errors/AppError';
import { OrganizationMembershipModel } from '../models/OrganizationMembership.model';
import { UserModel } from '../models/User.model';
import {
  createMemberSchema,
  updateMemberSchema,
} from '../validators/organization.validator';
import { AuditLogService } from './AuditLogService';

type CreateMemberInput = z.infer<typeof createMemberSchema>;
type UpdateMemberInput = z.infer<typeof updateMemberSchema>;

export class UserMembershipService {
  static async listMembers(orgId: Types.ObjectId) {
    const memberships = await OrganizationMembershipModel.find({ orgId })
      .populate('userId', 'name email phone status preferredLanguage lastLoginAt')
      .sort({ createdAt: -1 })
      .lean()
      .exec();

    return memberships.map((m) => ({
      membershipId: m._id.toString(),
      orgId: m.orgId.toString(),
      role: m.role,
      permissions: m.permissions,
      status: m.status,
      user: m.userId,
      createdAt: m.createdAt,
    }));
  }

  static async addMember(
    orgId: Types.ObjectId,
    input: CreateMemberInput,
    actorUid: string,
    actorRole: string,
    correlationId?: string
  ) {
    const email = input.email.toLowerCase().trim();
    let user = await UserModel.findOne({ email }).exec();

    if (!user) {
      if (!input.password) {
        throw new ValidationError(
          'Password is required when creating a new user account'
        );
      }
      const passwordHash = await bcrypt.hash(input.password, 12);
      user = await UserModel.create({
        name: input.name,
        email,
        phone: input.phone,
        passwordHash,
        platformRole: PlatformRole.USER,
        status: UserStatus.ACTIVE,
        preferredLanguage: 'bn',
      });
    }

    const existingMembership = await OrganizationMembershipModel.findOne({
      orgId,
      userId: user._id,
    }).exec();

    if (existingMembership) {
      throw new ConflictError(
        'User already has a membership in this organization',
        'MEMBERSHIP_EXISTS'
      );
    }

    const permissions =
      input.permissions && input.permissions.length > 0
        ? input.permissions
        : ROLE_DEFAULT_PERMISSIONS[input.role];

    const membership = await OrganizationMembershipModel.create({
      orgId,
      userId: user._id,
      role: input.role,
      permissions,
      status: MembershipStatus.ACTIVE,
      createdBy: new Types.ObjectId(actorUid),
    });

    await AuditLogService.record({
      orgId,
      actorUid,
      actorRole,
      action: 'MEMBER_ADDED',
      entityType: 'OrganizationMembership',
      entityId: membership._id.toString(),
      correlationId,
      afterSnapshot: {
        userId: user._id.toString(),
        email: user.email,
        role: membership.role,
        status: membership.status,
      },
    });

    return {
      membershipId: membership._id.toString(),
      orgId: membership.orgId.toString(),
      role: membership.role,
      permissions: membership.permissions,
      status: membership.status,
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        phone: user.phone,
      },
    };
  }

  private static async assertNotLastActiveAdmin(
    orgId: Types.ObjectId,
    targetMembershipId: Types.ObjectId
  ): Promise<void> {
    const activeAdminCount = await OrganizationMembershipModel.countDocuments({
      orgId,
      role: OrgRole.ADMIN,
      status: MembershipStatus.ACTIVE,
      _id: { $ne: targetMembershipId },
    }).exec();

    if (activeAdminCount === 0) {
      throw new ConflictError(
        'Cannot deactivate or remove role from the last active organization Admin',
        'LAST_ADMIN_PROTECTION'
      );
    }
  }

  static async updateMember(
    orgId: Types.ObjectId,
    membershipId: string,
    input: UpdateMemberInput,
    actorUid: string,
    actorRole: string,
    correlationId?: string
  ) {
    if (!Types.ObjectId.isValid(membershipId)) {
      throw new ValidationError('Invalid membership ID');
    }

    const membership = await OrganizationMembershipModel.findOne({
      _id: new Types.ObjectId(membershipId),
      orgId,
    }).exec();

    if (!membership) {
      throw new NotFoundError('Organization membership not found');
    }

    const isCurrentlyActiveAdmin =
      membership.role === OrgRole.ADMIN &&
      membership.status === MembershipStatus.ACTIVE;

    const willDemoteAdmin =
      input.role !== undefined && input.role !== OrgRole.ADMIN;
    const willDeactivateAdmin =
      input.status !== undefined && input.status !== MembershipStatus.ACTIVE;

    if (isCurrentlyActiveAdmin && (willDemoteAdmin || willDeactivateAdmin)) {
      await this.assertNotLastActiveAdmin(orgId, membership._id);
    }

    const beforeSnapshot = {
      role: membership.role,
      permissions: membership.permissions,
      status: membership.status,
    };

    if (input.role !== undefined) {
      membership.role = input.role;
      if (!input.permissions) {
        membership.permissions = ROLE_DEFAULT_PERMISSIONS[input.role];
      }
    }
    if (input.permissions !== undefined) {
      membership.permissions = input.permissions;
    }
    if (input.status !== undefined) {
      membership.status = input.status;
    }

    await membership.save();

    await AuditLogService.record({
      orgId,
      actorUid,
      actorRole,
      action: 'MEMBER_UPDATED',
      entityType: 'OrganizationMembership',
      entityId: membership._id.toString(),
      reason: input.reason,
      correlationId,
      beforeSnapshot,
      afterSnapshot: {
        role: membership.role,
        permissions: membership.permissions,
        status: membership.status,
      },
    });

    return membership;
  }
}
