import { Types } from 'mongoose';
import { z } from 'zod';
import { NotFoundError, ValidationError } from '../errors/AppError';
import { CampaignModel, CampaignStatus } from '../models/Campaign.model';
import { DonationHeadModel } from '../models/DonationHead.model';
import { assertNonNegativePaisa, bdtToPaisa } from '../utils/money';
import {
  createCampaignSchema,
  updateCampaignSchema,
} from '../validators/donation.validator';
import { AuditLogService } from './AuditLogService';

type CreateCampaignInput = z.infer<typeof createCampaignSchema>;
type UpdateCampaignInput = z.infer<typeof updateCampaignSchema>;

export class CampaignService {
  static async list(orgId: Types.ObjectId, status?: CampaignStatus) {
    const filter: Record<string, unknown> = { orgId };
    if (status) filter.status = status;

    return CampaignModel.find(filter)
      .populate('donationHeadId', 'nameBn nameEn')
      .sort({ startDate: -1 })
      .lean()
      .exec();
  }

  static async create(
    orgId: Types.ObjectId,
    input: CreateCampaignInput,
    actorUid: string,
    actorRole: string,
    correlationId?: string
  ) {
    if (!Types.ObjectId.isValid(input.donationHeadId)) {
      throw new ValidationError('Invalid donationHeadId');
    }

    const head = await DonationHeadModel.findOne({
      _id: new Types.ObjectId(input.donationHeadId),
      orgId,
    }).exec();
    if (!head) {
      throw new NotFoundError('Donation head not found in this organization');
    }

    let targetAmountPaisa: number | null = null;
    if (input.targetAmountBdt !== undefined && input.targetAmountBdt !== null && input.targetAmountBdt !== '') {
      targetAmountPaisa = bdtToPaisa(input.targetAmountBdt);
      assertNonNegativePaisa(targetAmountPaisa, 'Target amount');
    }

    if (input.endDate && input.endDate < input.startDate) {
      throw new ValidationError('Campaign endDate cannot be earlier than startDate');
    }

    const campaign = await CampaignModel.create({
      orgId,
      nameBn: input.nameBn.trim(),
      nameEn: input.nameEn.trim(),
      description: input.description ?? undefined,
      donationHeadId: head._id,
      startDate: input.startDate,
      endDate: input.endDate ?? null,
      status: input.status,
      targetAmountPaisa,
      createdBy: new Types.ObjectId(actorUid),
    });

    await AuditLogService.record({
      orgId,
      actorUid,
      actorRole,
      action: 'CAMPAIGN_CREATED',
      entityType: 'Campaign',
      entityId: campaign._id.toString(),
      correlationId,
      afterSnapshot: { nameEn: campaign.nameEn, status: campaign.status },
    });

    return campaign;
  }

  static async update(
    orgId: Types.ObjectId,
    campaignId: string,
    input: UpdateCampaignInput,
    actorUid: string,
    actorRole: string,
    correlationId?: string
  ) {
    if (!Types.ObjectId.isValid(campaignId)) {
      throw new ValidationError('Invalid campaign ID');
    }

    const campaign = await CampaignModel.findOne({
      _id: new Types.ObjectId(campaignId),
      orgId,
    }).exec();
    if (!campaign) {
      throw new NotFoundError('Campaign not found');
    }

    if (input.nameBn !== undefined) campaign.nameBn = input.nameBn.trim();
    if (input.nameEn !== undefined) campaign.nameEn = input.nameEn.trim();
    if (input.description !== undefined) {
      campaign.description = input.description ?? undefined;
    }
    if (input.status !== undefined) campaign.status = input.status;
    if (input.startDate !== undefined) campaign.startDate = input.startDate;
    if (input.endDate !== undefined) campaign.endDate = input.endDate;
    if (input.targetAmountBdt !== undefined) {
      if (input.targetAmountBdt === null || input.targetAmountBdt === '') {
        campaign.targetAmountPaisa = null;
      } else {
        const p = bdtToPaisa(input.targetAmountBdt);
        assertNonNegativePaisa(p, 'Target amount');
        campaign.targetAmountPaisa = p;
      }
    }
    campaign.updatedBy = new Types.ObjectId(actorUid);

    await campaign.save();

    await AuditLogService.record({
      orgId,
      actorUid,
      actorRole,
      action: 'CAMPAIGN_UPDATED',
      entityType: 'Campaign',
      entityId: campaign._id.toString(),
      correlationId,
      afterSnapshot: { nameEn: campaign.nameEn, status: campaign.status },
    });

    return campaign;
  }
}
