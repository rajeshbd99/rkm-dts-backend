import mongoose, { Types } from 'mongoose';
import { z } from 'zod';
import {
  ConflictError,
  NotFoundError,
  PeriodLockedError,
  ValidationError,
} from '../errors/AppError';
import { CampaignModel } from '../models/Campaign.model';
import { nextOrgSequence } from '../models/Counter.model';
import {
  DonationHeadModel,
  DonationHeadStatus,
} from '../models/DonationHead.model';
import { DonorModel, DonorStatus } from '../models/Donor.model';
import { OrganizationModel } from '../models/Organization.model';
import {
  DonationType,
  PaymentMethod,
  PaymentModel,
  PaymentStatus,
} from '../models/Payment.model';
import { PeriodLockModel, PeriodLockStatus } from '../models/PeriodLock.model';
import { ReceiptModel, ReceiptStatus } from '../models/Receipt.model';
import { UserModel } from '../models/User.model';
import {
  paisaToBengaliWords,
  paisaToEnglishWords,
} from '../utils/bengaliWords';
import { computeRequestHash } from '../utils/idempotency';
import {
  assertPositivePaisa,
  bdtToPaisa,
  paisaToBdtString,
} from '../utils/money';
import {
  createOccasionalDonationSchema,
  listOccasionalDonationsQuerySchema,
} from '../validators/donation.validator';
import { AssignmentService } from './AssignmentService';
import { AuditLogService } from './AuditLogService';
import { PeriodLockService } from './PeriodLockService';

type CreateDonationInput = z.infer<typeof createOccasionalDonationSchema>;
type ListDonationsQuery = z.infer<typeof listOccasionalDonationsQuerySchema>;

export class OccasionalDonationService {
  static async create(
    orgId: Types.ObjectId,
    input: CreateDonationInput,
    actorUid: string,
    actorName: string,
    actorRole: string,
    correlationId?: string,
    simulatePostReceiptFailure = false
  ) {
    const amountPaisa = bdtToPaisa(input.amountBdt);
    assertPositivePaisa(amountPaisa, 'Donation amount');

    const transactionDate = input.transactionDate ?? new Date();

    const requestHash = computeRequestHash({
      operation: 'OCCASIONAL_DONATION',
      orgId: orgId.toString(),
      donorId: input.donorId ?? null,
      isAnonymous: Boolean(input.isAnonymous),
      walkInDonorName: input.walkInDonorName ?? null,
      donationHeadId: input.donationHeadId,
      campaignId: input.campaignId ?? null,
      amountPaisa,
      paymentMethod: input.paymentMethod,
      transactionReference: input.transactionReference ?? null,
    });

    // 1. Scoped idempotency check
    const existingPayment = await PaymentModel.findOne({
      orgId,
      idempotencyKey: input.idempotencyKey,
    })
      .lean()
      .exec();

    if (existingPayment) {
      if (existingPayment.requestHash && existingPayment.requestHash !== requestHash) {
        throw new ConflictError(
          'Idempotency key already used with a different donation payload',
          'IDEMPOTENCY_CONFLICT'
        );
      }
      const existingReceipt = await ReceiptModel.findOne({
        orgId,
        paymentId: existingPayment._id,
      })
        .lean()
        .exec();
      return {
        payment: existingPayment,
        receipt: existingReceipt,
        idempotentReplay: true,
      };
    }

    // 2. Period-lock check
    const lockedPeriod = await PeriodLockModel.findOne({
      orgId,
      status: PeriodLockStatus.CLOSED,
      periodStart: { $lte: transactionDate },
      periodEnd: { $gte: transactionDate },
    })
      .lean()
      .exec();

    if (lockedPeriod) {
      throw new PeriodLockedError(
        'Cannot record donation in a closed financial period'
      );
    }

    // 3. Validate Donation Head & Campaign & Donor
    if (!Types.ObjectId.isValid(input.donationHeadId)) {
      throw new ValidationError('Invalid donationHeadId');
    }
    const head = await DonationHeadModel.findOne({
      _id: new Types.ObjectId(input.donationHeadId),
      orgId,
    })
      .lean()
      .exec();
    if (!head || head.status !== DonationHeadStatus.ACTIVE) {
      throw new NotFoundError('Active donation head not found in this organization');
    }

    let campaign = null;
    if (input.campaignId) {
      if (!Types.ObjectId.isValid(input.campaignId)) {
        throw new ValidationError('Invalid campaignId');
      }
      campaign = await CampaignModel.findOne({
        _id: new Types.ObjectId(input.campaignId),
        orgId,
      })
        .lean()
        .exec();
      if (!campaign) {
        throw new NotFoundError('Campaign not found in this organization');
      }
    }

    let donor = null;
    if (!input.isAnonymous && input.donorId) {
      if (!Types.ObjectId.isValid(input.donorId)) {
        throw new ValidationError('Invalid donorId');
      }
      donor = await DonorModel.findOne({
        _id: new Types.ObjectId(input.donorId),
        orgId,
        status: { $ne: DonorStatus.MERGED },
      })
        .lean()
        .exec();
      if (!donor) {
        throw new NotFoundError('Donor not found in this organization');
      }
      await AssignmentService.assertModeratorDonorAccess(
        orgId,
        actorUid,
        actorRole,
        donor
      );
    }

    const org = await OrganizationModel.findById(orgId).lean().exec();
    if (!org) {
      throw new NotFoundError('Organization not found');
    }

    let collectorId = new Types.ObjectId(actorUid);
    let collectorName = actorName;
    if (input.collectorId && Types.ObjectId.isValid(input.collectorId)) {
      const collectorUser = await UserModel.findById(input.collectorId).lean().exec();
      if (collectorUser) {
        collectorId = collectorUser._id;
        collectorName = collectorUser.name;
      }
    }

    const isCash = input.paymentMethod === PaymentMethod.CASH;

    // 4. Transactional finalization
    const session = await mongoose.startSession();
    let createdPayment: unknown = null;
    let createdReceipt: unknown = null;

    try {
      await session.withTransaction(async () => {
        await PeriodLockService.assertPeriodOpen(orgId, transactionDate, session);
        const now = new Date();
        const year = now.getUTCFullYear();
        const series = org.receiptSettings?.occasionalSeries || 'OD';
        const resetPolicy = org.receiptSettings?.resetPolicy || 'ANNUAL';
        const counterKey =
          resetPolicy === 'ANNUAL'
            ? `RECEIPT:${series}:${year}`
            : `RECEIPT:${series}:CONTINUOUS`;

        const seq = await nextOrgSequence(orgId, counterKey, session);
        const receiptNumber = `${org.organizationCode}-${series}-${year}-${String(seq).padStart(5, '0')}`;

        const [paymentDoc] = await PaymentModel.create(
          [
            {
              orgId,
              donorId: donor ? donor._id : null,
              isAnonymous: input.isAnonymous || !donor,
              walkInDonorName: input.walkInDonorName ?? undefined,
              donationType: DonationType.OCCASIONAL,
              donationHeadId: head._id,
              campaignId: campaign ? campaign._id : null,
              transactionDate,
              amountPaisa,
              paymentMethod: input.paymentMethod,
              isCash,
              transactionReference: input.transactionReference ?? undefined,
              collectorId,
              status: PaymentStatus.FINALIZED,
              idempotencyKey: input.idempotencyKey,
              requestHash,
              notes: input.notes ?? undefined,
              createdBy: new Types.ObjectId(actorUid),
              finalizedAt: now,
            },
          ],
          { session }
        );

        const [receiptDoc] = await ReceiptModel.create(
          [
            {
              orgId,
              receiptNumber,
              receiptSeries: series,
              year,
              sequenceNumber: seq,
              paymentId: paymentDoc._id,
              receiptType: 'OCCASIONAL',
              donorSnapshot: {
                donorId: donor ? donor._id.toString() : null,
                donorCode: donor ? donor.donorCode : null,
                name: donor
                  ? donor.name
                  : input.walkInDonorName?.trim() || 'Anonymous / Walk-in',
                phone: donor?.phone ?? null,
                address: donor?.address ?? null,
                isAnonymous: input.isAnonymous || !donor,
              },
              organizationSnapshot: {
                organizationCode: org.organizationCode,
                nameBn: org.nameBn,
                nameEn: org.nameEn,
                address: org.profile?.address ?? null,
                phone: org.profile?.phone ?? null,
                email: org.profile?.email ?? null,
              },
              donationSnapshot: {
                headNameBn: head.nameBn,
                headNameEn: head.nameEn,
                campaignNameBn: campaign?.nameBn ?? null,
                campaignNameEn: campaign?.nameEn ?? null,
                paymentMethod: input.paymentMethod,
                isCash,
                transactionReference: input.transactionReference ?? null,
                transactionDate,
                collectorName,
                notes: input.notes ?? null,
              },
              amountSnapshot: {
                amountPaisa,
                amountBdtString: paisaToBdtString(amountPaisa),
                amountWordsBn: paisaToBengaliWords(amountPaisa),
                amountWordsEn: paisaToEnglishWords(amountPaisa),
              },
              status: ReceiptStatus.ISSUED,
              reprintCount: 0,
              issuedAt: now,
              issuedBy: new Types.ObjectId(actorUid),
            },
          ],
          { session }
        );

        if (simulatePostReceiptFailure) {
          throw new Error('Simulated transaction failure after receipt creation');
        }

        paymentDoc.receiptId = receiptDoc._id;
        await paymentDoc.save({ session });

        if (donor) {
          await DonorModel.updateOne(
            { _id: donor._id, orgId },
            { $set: { hasFinancialHistory: true } },
            { session }
          ).exec();
        }

        await AuditLogService.record({
          orgId,
          actorUid,
          actorRole,
          action: 'OCCASIONAL_DONATION_FINALIZED',
          entityType: 'Payment',
          entityId: paymentDoc._id.toString(),
          correlationId,
          session,
          afterSnapshot: {
            receiptNumber,
            amountPaisa,
            paymentMethod: input.paymentMethod,
            isCash,
            donorId: donor ? donor._id.toString() : null,
          },
        });

        createdPayment = paymentDoc;
        createdReceipt = receiptDoc;
      });
    } catch (err: unknown) {
      // Handle rare concurrent idempotency race
      if (
        err &&
        typeof err === 'object' &&
        'code' in err &&
        (err as { code?: number }).code === 11000
      ) {
        const replay = await PaymentModel.findOne({
          orgId,
          idempotencyKey: input.idempotencyKey,
        })
          .lean()
          .exec();
        if (replay) {
          if (replay.requestHash && replay.requestHash !== requestHash) {
            throw new ConflictError(
              'Idempotency key already used with a different donation payload',
              'IDEMPOTENCY_CONFLICT'
            );
          }
          const replayReceipt = await ReceiptModel.findOne({
            orgId,
            paymentId: replay._id,
          })
            .lean()
            .exec();
          return {
            payment: replay,
            receipt: replayReceipt,
            idempotentReplay: true,
          };
        }
        throw new ConflictError('Duplicate donation or receipt conflict');
      }
      throw err;
    } finally {
      await session.endSession();
    }

    return {
      payment: createdPayment,
      receipt: createdReceipt,
      idempotentReplay: false,
    };
  }

  static async list(
    orgId: Types.ObjectId,
    query: ListDonationsQuery,
    actorUid?: string,
    actorRole?: string
  ) {
    const filter: Record<string, unknown> = {
      orgId,
      donationType: DonationType.OCCASIONAL,
    };
    if (actorUid && actorRole) {
      const allowedIds = await AssignmentService.getAllowedDonorIds(
        orgId,
        actorUid,
        actorRole
      );
      if (allowedIds !== null) {
        filter.donorId = { $in: allowedIds };
      }
    }
    if (query.donorId && Types.ObjectId.isValid(query.donorId)) {
      filter.donorId = new Types.ObjectId(query.donorId);
    }
    if (query.donationHeadId && Types.ObjectId.isValid(query.donationHeadId)) {
      filter.donationHeadId = new Types.ObjectId(query.donationHeadId);
    }
    if (query.campaignId && Types.ObjectId.isValid(query.campaignId)) {
      filter.campaignId = new Types.ObjectId(query.campaignId);
    }
    if (query.paymentMethod) {
      filter.paymentMethod = query.paymentMethod;
    }

    const skip = (query.page - 1) * query.limit;
    const [items, total] = await Promise.all([
      PaymentModel.find(filter)
        .populate('donorId', 'donorCode name phone')
        .populate('donationHeadId', 'nameBn nameEn')
        .populate('campaignId', 'nameBn nameEn')
        .populate('receiptId', 'receiptNumber status reprintCount')
        .sort({ transactionDate: -1, createdAt: -1 })
        .skip(skip)
        .limit(query.limit)
        .lean()
        .exec(),
      PaymentModel.countDocuments(filter).exec(),
    ]);

    return {
      items,
      pagination: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  static async getById(orgId: Types.ObjectId, paymentId: string) {
    if (!Types.ObjectId.isValid(paymentId)) {
      throw new ValidationError('Invalid payment ID');
    }
    const payment = await PaymentModel.findOne({
      _id: new Types.ObjectId(paymentId),
      orgId,
      donationType: DonationType.OCCASIONAL,
    })
      .populate('donorId', 'donorCode name phone')
      .populate('donationHeadId', 'nameBn nameEn')
      .populate('campaignId', 'nameBn nameEn')
      .populate('receiptId')
      .lean()
      .exec();

    if (!payment) {
      throw new NotFoundError('Occasional donation not found');
    }
    return payment;
  }
}
