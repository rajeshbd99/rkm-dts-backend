import { Types } from 'mongoose';
import { z } from 'zod';
import { ConflictError, NotFoundError, ValidationError } from '../errors/AppError';
import {
  DonationHeadModel,
  DonationHeadStatus,
} from '../models/DonationHead.model';
import {
  createDonationHeadSchema,
  updateDonationHeadSchema,
} from '../validators/donation.validator';
import { AuditLogService } from './AuditLogService';

type CreateHeadInput = z.infer<typeof createDonationHeadSchema>;
type UpdateHeadInput = z.infer<typeof updateDonationHeadSchema>;

export class DonationHeadService {
  static async list(orgId: Types.ObjectId, includeInactive = false) {
    const filter: Record<string, unknown> = { orgId };
    if (!includeInactive) {
      filter.status = DonationHeadStatus.ACTIVE;
    }
    return DonationHeadModel.find(filter).sort({ nameEn: 1 }).lean().exec();
  }

  static async create(
    orgId: Types.ObjectId,
    input: CreateHeadInput,
    actorUid: string,
    actorRole: string,
    correlationId?: string
  ) {
    const existing = await DonationHeadModel.findOne({
      orgId,
      nameEn: new RegExp(`^${input.nameEn.trim()}$`, 'i'),
    }).exec();
    if (existing) {
      throw new ConflictError(
        `Donation head "${input.nameEn}" already exists`,
        'DONATION_HEAD_EXISTS'
      );
    }

    const head = await DonationHeadModel.create({
      orgId,
      nameBn: input.nameBn.trim(),
      nameEn: input.nameEn.trim(),
      description: input.description ?? undefined,
      status: DonationHeadStatus.ACTIVE,
      createdBy: new Types.ObjectId(actorUid),
    });

    await AuditLogService.record({
      orgId,
      actorUid,
      actorRole,
      action: 'DONATION_HEAD_CREATED',
      entityType: 'DonationHead',
      entityId: head._id.toString(),
      correlationId,
      afterSnapshot: { nameBn: head.nameBn, nameEn: head.nameEn },
    });

    return head;
  }

  static async update(
    orgId: Types.ObjectId,
    headId: string,
    input: UpdateHeadInput,
    actorUid: string,
    actorRole: string,
    correlationId?: string
  ) {
    if (!Types.ObjectId.isValid(headId)) {
      throw new ValidationError('Invalid donation head ID');
    }

    const head = await DonationHeadModel.findOne({
      _id: new Types.ObjectId(headId),
      orgId,
    }).exec();
    if (!head) {
      throw new NotFoundError('Donation head not found');
    }

    if (input.nameBn !== undefined) head.nameBn = input.nameBn.trim();
    if (input.nameEn !== undefined) head.nameEn = input.nameEn.trim();
    if (input.description !== undefined) {
      head.description = input.description ?? undefined;
    }
    if (input.status !== undefined) head.status = input.status;
    head.updatedBy = new Types.ObjectId(actorUid);

    await head.save();

    await AuditLogService.record({
      orgId,
      actorUid,
      actorRole,
      action: 'DONATION_HEAD_UPDATED',
      entityType: 'DonationHead',
      entityId: head._id.toString(),
      correlationId,
      afterSnapshot: {
        nameBn: head.nameBn,
        nameEn: head.nameEn,
        status: head.status,
      },
    });

    return head;
  }
}
