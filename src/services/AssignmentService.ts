import { Types } from 'mongoose';
import { z } from 'zod';
import { MembershipStatus, OrgRole } from '../constants/roles';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../errors/AppError';
import {
  AssignmentScopeType,
  ModeratorAssignmentModel,
} from '../models/ModeratorAssignment.model';
import { DonorModel } from '../models/Donor.model';
import { OrganizationMembershipModel } from '../models/OrganizationMembership.model';
import { AuditLogService } from './AuditLogService';

export const createAssignmentSchema = z.object({
  moderatorUserId: z.string().trim().min(1),
  scopeType: z.nativeEnum(AssignmentScopeType),
  areas: z.array(z.string().trim().min(1)).default([]),
  donorIds: z.array(z.string().trim().min(1)).default([]),
  notes: z.string().trim().max(500).optional(),
});

export class AssignmentService {
  static async assign(
    orgId: Types.ObjectId,
    input: z.infer<typeof createAssignmentSchema>,
    actorUid: string,
    actorRole: string,
    correlationId?: string
  ) {
    if (!Types.ObjectId.isValid(input.moderatorUserId)) {
      throw new ValidationError('Invalid moderatorUserId');
    }

    const membership = await OrganizationMembershipModel.findOne({
      orgId,
      userId: new Types.ObjectId(input.moderatorUserId),
      role: OrgRole.MODERATOR,
      status: MembershipStatus.ACTIVE,
    })
      .lean()
      .exec();

    if (!membership) {
      throw new NotFoundError('Active Moderator membership not found in this organization');
    }

    const donorObjectIds = input.donorIds.map((id) => {
      if (!Types.ObjectId.isValid(id)) {
        throw new ValidationError(`Invalid donorId in assignment: ${id}`);
      }
      return new Types.ObjectId(id);
    });

    const doc = await ModeratorAssignmentModel.create({
      orgId,
      moderatorUserId: new Types.ObjectId(input.moderatorUserId),
      scopeType: input.scopeType,
      areas: input.areas.map((a) => a.trim().toLowerCase()),
      donorIds: donorObjectIds,
      isActive: true,
      notes: input.notes,
      assignedBy: new Types.ObjectId(actorUid),
      assignedAt: new Date(),
    });

    await AuditLogService.record({
      orgId,
      actorUid,
      actorRole,
      action: 'MODERATOR_ASSIGNED',
      entityType: 'ModeratorAssignment',
      entityId: String(doc._id),
      correlationId,
      afterSnapshot: {
        moderatorUserId: input.moderatorUserId,
        scopeType: input.scopeType,
        areas: doc.areas,
        donorCount: donorObjectIds.length,
      },
    });

    return doc.toObject();
  }

  static async revoke(
    orgId: Types.ObjectId,
    assignmentId: string,
    reason: string,
    actorUid: string,
    actorRole: string,
    correlationId?: string
  ) {
    if (!Types.ObjectId.isValid(assignmentId)) {
      throw new ValidationError('Invalid assignmentId');
    }

    const doc = await ModeratorAssignmentModel.findOne({
      _id: new Types.ObjectId(assignmentId),
      orgId,
    }).exec();

    if (!doc) throw new NotFoundError('Assignment not found');
    if (!doc.isActive) throw new ConflictError('Assignment is already revoked');

    doc.isActive = false;
    doc.revokedBy = new Types.ObjectId(actorUid);
    doc.revokedAt = new Date();
    doc.revokeReason = reason;
    await doc.save();

    await AuditLogService.record({
      orgId,
      actorUid,
      actorRole,
      action: 'MODERATOR_ASSIGNMENT_REVOKED',
      entityType: 'ModeratorAssignment',
      entityId: String(doc._id),
      reason,
      correlationId,
    });

    return doc.toObject();
  }

  static async list(
    orgId: Types.ObjectId,
    actorUid: string,
    actorRole: string,
    moderatorUserId?: string
  ) {
    const filter: Record<string, unknown> = { orgId };
    if (actorRole === OrgRole.MODERATOR) {
      filter.moderatorUserId = new Types.ObjectId(actorUid);
    } else if (moderatorUserId) {
      if (!Types.ObjectId.isValid(moderatorUserId)) {
        throw new ValidationError('Invalid moderatorUserId');
      }
      filter.moderatorUserId = new Types.ObjectId(moderatorUserId);
    }

    return ModeratorAssignmentModel.find(filter)
      .populate('moderatorUserId', 'name email')
      .populate('assignedBy', 'name email')
      .sort({ assignedAt: -1 })
      .lean()
      .exec();
  }

  static async getAllowedDonorIds(
    orgId: Types.ObjectId,
    actorUid: string,
    actorRole: string
  ): Promise<Types.ObjectId[] | null> {
    if (actorRole !== OrgRole.MODERATOR) return null;

    const assignments = await ModeratorAssignmentModel.find({
      orgId,
      moderatorUserId: new Types.ObjectId(actorUid),
      isActive: true,
    })
      .lean()
      .exec();

    if (assignments.length === 0) {
      throw new ForbiddenError(
        'No active collection assignment for this Moderator',
        'NO_ACTIVE_ASSIGNMENT'
      );
    }

    if (assignments.some((a) => a.scopeType === AssignmentScopeType.ALL)) {
      return null;
    }

    const explicitIds = new Set<string>();
    const areaNames = new Set<string>();

    for (const a of assignments) {
      if (a.scopeType === AssignmentScopeType.DONOR) {
        for (const id of a.donorIds) {
          explicitIds.add(String(id));
        }
      } else if (a.scopeType === AssignmentScopeType.AREA) {
        for (const area of a.areas) {
          areaNames.add(area.trim().toLowerCase());
        }
      }
    }

    const orClauses: Record<string, unknown>[] = [];
    if (explicitIds.size > 0) {
      orClauses.push({
        _id: {
          $in: Array.from(explicitIds).map((id) => new Types.ObjectId(id)),
        },
      });
    }
    if (areaNames.size > 0) {
      orClauses.push({
        area: {
          $in: Array.from(areaNames).map(
            (name) => new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i')
          ),
        },
      });
    }

    if (orClauses.length === 0) {
      return [];
    }

    const matchingDonors = await DonorModel.find({
      orgId,
      $or: orClauses,
    })
      .select('_id')
      .lean()
      .exec();

    return matchingDonors.map((d) => d._id);
  }

  static async assertModeratorDonorAccess(
    orgId: Types.ObjectId,
    actorUid: string,
    actorRole: string,
    donor: { _id: Types.ObjectId; area?: string | null }
  ): Promise<void> {
    if (actorRole !== OrgRole.MODERATOR) return;

    const assignments = await ModeratorAssignmentModel.find({
      orgId,
      moderatorUserId: new Types.ObjectId(actorUid),
      isActive: true,
    })
      .lean()
      .exec();

    if (assignments.length === 0) {
      throw new ForbiddenError(
        'No active collection assignment for this Moderator',
        'NO_ACTIVE_ASSIGNMENT'
      );
    }

    if (assignments.some((a) => a.scopeType === AssignmentScopeType.ALL)) return;

    const donorIdStr = String(donor._id);
    const donorArea = donor.area?.trim().toLowerCase() ?? '';

    const allowed = assignments.some((a) => {
      if (a.scopeType === AssignmentScopeType.DONOR) {
        return a.donorIds.some((id) => String(id) === donorIdStr);
      }
      if (a.scopeType === AssignmentScopeType.AREA) {
        return Boolean(donorArea && a.areas.includes(donorArea));
      }
      return false;
    });

    if (!allowed) {
      throw new ForbiddenError(
        'Donor is outside your assigned collection scope',
        'OUTSIDE_ASSIGNMENT_SCOPE'
      );
    }
  }
}
