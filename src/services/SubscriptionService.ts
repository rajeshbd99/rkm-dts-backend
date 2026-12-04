import mongoose, { Types } from 'mongoose';
import { z } from 'zod';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../errors/AppError';
import { nextOrgSequence } from '../models/Counter.model';
import { DonorModel, DonorStatus } from '../models/Donor.model';
import { MonthlyDueModel } from '../models/MonthlyDue.model';
import {
  SubscriptionModel,
  SubscriptionStatus,
} from '../models/Subscription.model';
import { SubscriptionAmountHistoryModel } from '../models/SubscriptionAmountHistory.model';
import {
  compareMonthKey,
  computeFirstEligibleMonthKey,
  computeResumeEligibleMonthKey,
  getNextMonthKey,
  isDueOverdue,
  toDhakaParts,
} from '../utils/bdCalendar';
import { assertPositivePaisa, bdtToPaisa } from '../utils/money';
import {
  createSubscriptionSchema,
  listSubscriptionsQuerySchema,
  subscriptionLifecycleSchema,
  updateSubscriptionSchema,
} from '../validators/monthly.validator';
import { AssignmentService } from './AssignmentService';
import { AuditLogService } from './AuditLogService';

type CreateSubInput = z.infer<typeof createSubscriptionSchema>;
type UpdateSubInput = z.infer<typeof updateSubscriptionSchema>;
type LifecycleInput = z.infer<typeof subscriptionLifecycleSchema>;
type ListSubQuery = z.infer<typeof listSubscriptionsQuerySchema>;

export class SubscriptionService {
  static async create(
    orgId: Types.ObjectId,
    input: CreateSubInput,
    actorUid: string,
    actorRole: string,
    correlationId?: string
  ) {
    if (!Types.ObjectId.isValid(input.donorId)) {
      throw new ValidationError('Invalid donorId');
    }

    let monthlyAmountPaisa: number;
    try {
      monthlyAmountPaisa = bdtToPaisa(input.monthlyAmountBdt);
      assertPositivePaisa(monthlyAmountPaisa, 'Monthly subscription amount');
    } catch (err) {
      throw new ValidationError(
        err instanceof Error ? err.message : 'Invalid monthly amount'
      );
    }

    const donor = await DonorModel.findOne({
      _id: new Types.ObjectId(input.donorId),
      orgId,
      status: DonorStatus.ACTIVE,
    })
      .lean()
      .exec();

    if (!donor) {
      throw new NotFoundError('Active donor not found in this organization');
    }
    await AssignmentService.assertModeratorDonorAccess(
      orgId,
      actorUid,
      actorRole,
      donor
    );

    if (input.collectorId && !Types.ObjectId.isValid(input.collectorId)) {
      throw new ValidationError('Invalid collectorId');
    }

    const startDate = input.startDate ?? new Date();
    const firstEligibleMonthKey = computeFirstEligibleMonthKey(startDate);
    const seq = await nextOrgSequence(orgId, 'SUB');
    const subscriptionCode = `SUB-${String(seq).padStart(5, '0')}`;

    const session = await mongoose.startSession();
    try {
      let createdSub: unknown = null;
      await session.withTransaction(async () => {
        const [sub] = await SubscriptionModel.create(
          [
            {
              orgId,
              donorId: donor._id,
              subscriptionCode,
              monthlyAmountPaisa,
              startDate,
              firstEligibleMonthKey,
              nextEligibleMonthKey: firstEligibleMonthKey,
              collectorId: input.collectorId
                ? new Types.ObjectId(input.collectorId)
                : null,
              reference: input.reference,
              notes: input.notes,
              status: SubscriptionStatus.ACTIVE,
              createdBy: new Types.ObjectId(actorUid),
            },
          ],
          { session }
        );

        await SubscriptionAmountHistoryModel.create(
          [
            {
              orgId,
              subscriptionId: sub._id,
              previousAmountPaisa: null,
              newAmountPaisa: monthlyAmountPaisa,
              effectiveFromMonthKey: firstEligibleMonthKey,
              reason: 'Initial subscription amount',
              changedBy: new Types.ObjectId(actorUid),
              changedAt: new Date(),
            },
          ],
          { session }
        );

        await AuditLogService.record({
          orgId,
          actorUid,
          actorRole,
          action: 'SUBSCRIPTION_CREATED',
          entityType: 'Subscription',
          entityId: String(sub._id),
          afterSnapshot: {
            subscriptionCode,
            donorId: String(donor._id),
            monthlyAmountPaisa,
            firstEligibleMonthKey,
          },
          correlationId,
          session,
        });

        createdSub = sub.toObject();
      });

      return createdSub;
    } finally {
      await session.endSession();
    }
  }

  static async list(
    orgId: Types.ObjectId,
    query: ListSubQuery,
    actorUid?: string,
    actorRole?: string
  ) {
    const filter: Record<string, unknown> = { orgId };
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
    if (query.donorId) {
      if (!Types.ObjectId.isValid(query.donorId)) {
        throw new ValidationError('Invalid donorId');
      }
      filter.donorId = new Types.ObjectId(query.donorId);
    }
    if (query.status) {
      filter.status = query.status;
    }
    if (query.search) {
      filter.subscriptionCode = { $regex: query.search, $options: 'i' };
    }

    const skip = (query.page - 1) * query.limit;
    const [items, total] = await Promise.all([
      SubscriptionModel.find(filter)
        .populate('donorId', 'donorCode name phone status')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(query.limit)
        .lean()
        .exec(),
      SubscriptionModel.countDocuments(filter).exec(),
    ]);

    return {
      items,
      total,
      page: query.page,
      limit: query.limit,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    };
  }

  static async getById(
    orgId: Types.ObjectId,
    subscriptionId: string,
    actorUid?: string,
    actorRole?: string
  ) {
    if (!Types.ObjectId.isValid(subscriptionId)) {
      throw new ValidationError('Invalid subscriptionId');
    }

    const sub = await SubscriptionModel.findOne({
      _id: new Types.ObjectId(subscriptionId),
      orgId,
    })
      .populate('donorId', 'donorCode name phone area creditBalancePaisa status')
      .lean()
      .exec();

    if (!sub) {
      throw new NotFoundError('Subscription not found');
    }
    if (actorUid && actorRole) {
      const donorObj = sub.donorId as unknown as {
        _id: Types.ObjectId;
        area?: string;
      };
      await AssignmentService.assertModeratorDonorAccess(
        orgId,
        actorUid,
        actorRole,
        donorObj
      );
    }

    const [amountHistory, rawDues] = await Promise.all([
      SubscriptionAmountHistoryModel.find({
        orgId,
        subscriptionId: sub._id,
      })
        .sort({ effectiveFromMonthKey: 1, changedAt: 1 })
        .lean()
        .exec(),
      MonthlyDueModel.find({
        orgId,
        subscriptionId: sub._id,
      })
        .sort({ monthKey: 1 })
        .lean()
        .exec(),
    ]);

    const now = new Date();
    const dues = rawDues.map((d) => ({
      ...d,
      isOverdue: isDueOverdue(d.remainingBalancePaisa, d.overdueStartsAt, now),
    }));

    return {
      subscription: sub,
      amountHistory,
      dues,
    };
  }

  static async update(
    orgId: Types.ObjectId,
    subscriptionId: string,
    input: UpdateSubInput,
    actorUid: string,
    actorRole: string,
    correlationId?: string
  ) {
    if (!Types.ObjectId.isValid(subscriptionId)) {
      throw new ValidationError('Invalid subscriptionId');
    }

    const sub = await SubscriptionModel.findOne({
      _id: new Types.ObjectId(subscriptionId),
      orgId,
    }).exec();

    if (!sub) {
      throw new NotFoundError('Subscription not found');
    }

    if (sub.status === SubscriptionStatus.CANCELLED) {
      throw new ConflictError('Cannot update a cancelled subscription');
    }

    const before = {
      monthlyAmountPaisa: sub.monthlyAmountPaisa,
      collectorId: sub.collectorId,
      reference: sub.reference,
      notes: sub.notes,
    };

    if (input.collectorId !== undefined) {
      if (input.collectorId && !Types.ObjectId.isValid(input.collectorId)) {
        throw new ValidationError('Invalid collectorId');
      }
      sub.collectorId = input.collectorId
        ? new Types.ObjectId(input.collectorId)
        : null;
    }
    if (input.reference !== undefined) sub.reference = input.reference;
    if (input.notes !== undefined) sub.notes = input.notes;

    let amountChanged = false;
    let effectiveFromMonthKey: string | undefined;

    if (input.monthlyAmountBdt !== undefined) {
      let newAmountPaisa: number;
      try {
        newAmountPaisa = bdtToPaisa(input.monthlyAmountBdt);
        assertPositivePaisa(newAmountPaisa, 'Monthly subscription amount');
      } catch (err) {
        throw new ValidationError(
          err instanceof Error ? err.message : 'Invalid monthly amount'
        );
      }

      if (newAmountPaisa !== sub.monthlyAmountPaisa) {
        amountChanged = true;
        const currentMonthKey = toDhakaParts(new Date()).monthKey;
        effectiveFromMonthKey =
          input.effectiveFromMonthKey ?? getNextMonthKey(currentMonthKey);

        // Ensure effectiveFromMonthKey does not retroactively alter already-generated dues
        const existingDueForEffectiveMonth = await MonthlyDueModel.findOne({
          orgId,
          subscriptionId: sub._id,
          monthKey: { $gte: effectiveFromMonthKey },
        })
          .lean()
          .exec();

        if (existingDueForEffectiveMonth) {
          throw new ConflictError(
            `Cannot set effectiveFromMonthKey=${effectiveFromMonthKey} because due ${existingDueForEffectiveMonth.monthKey} is already generated`
          );
        }

        const prevAmount = sub.monthlyAmountPaisa;
        sub.monthlyAmountPaisa = newAmountPaisa;

        await SubscriptionAmountHistoryModel.create({
          orgId,
          subscriptionId: sub._id,
          previousAmountPaisa: prevAmount,
          newAmountPaisa,
          effectiveFromMonthKey,
          reason: input.amountChangeReason ?? 'Subscription amount updated',
          changedBy: new Types.ObjectId(actorUid),
          changedAt: new Date(),
        });
      }
    }

    sub.updatedBy = new Types.ObjectId(actorUid);
    await sub.save();

    await AuditLogService.record({
      orgId,
      actorUid,
      actorRole,
      action: amountChanged ? 'SUBSCRIPTION_AMOUNT_UPDATED' : 'SUBSCRIPTION_UPDATED',
      entityType: 'Subscription',
      entityId: String(sub._id),
      beforeSnapshot: before,
      afterSnapshot: {
        monthlyAmountPaisa: sub.monthlyAmountPaisa,
        effectiveFromMonthKey,
        collectorId: sub.collectorId,
        reference: sub.reference,
        notes: sub.notes,
      },
      reason: input.amountChangeReason,
      correlationId,
    });

    return sub.toObject();
  }

  static async pause(
    orgId: Types.ObjectId,
    subscriptionId: string,
    input: LifecycleInput,
    actorUid: string,
    actorRole: string,
    correlationId?: string
  ) {
    if (!Types.ObjectId.isValid(subscriptionId)) {
      throw new ValidationError('Invalid subscriptionId');
    }

    const sub = await SubscriptionModel.findOne({
      _id: new Types.ObjectId(subscriptionId),
      orgId,
    }).exec();

    if (!sub) {
      throw new NotFoundError('Subscription not found');
    }
    if (sub.status !== SubscriptionStatus.ACTIVE) {
      throw new ConflictError('Only ACTIVE subscriptions can be paused');
    }

    const beforeStatus = sub.status;
    sub.status = SubscriptionStatus.PAUSED;
    sub.pausedAt = new Date();
    sub.updatedBy = new Types.ObjectId(actorUid);
    await sub.save();

    await AuditLogService.record({
      orgId,
      actorUid,
      actorRole,
      action: 'SUBSCRIPTION_PAUSED',
      entityType: 'Subscription',
      entityId: String(sub._id),
      beforeSnapshot: { status: beforeStatus },
      afterSnapshot: { status: sub.status, pausedAt: sub.pausedAt },
      reason: input.reason,
      correlationId,
    });

    return sub.toObject();
  }

  static async resume(
    orgId: Types.ObjectId,
    subscriptionId: string,
    input: LifecycleInput,
    actorUid: string,
    actorRole: string,
    correlationId?: string
  ) {
    if (!Types.ObjectId.isValid(subscriptionId)) {
      throw new ValidationError('Invalid subscriptionId');
    }

    const sub = await SubscriptionModel.findOne({
      _id: new Types.ObjectId(subscriptionId),
      orgId,
    }).exec();

    if (!sub) {
      throw new NotFoundError('Subscription not found');
    }
    if (sub.status !== SubscriptionStatus.PAUSED) {
      throw new ConflictError('Only PAUSED subscriptions can be resumed');
    }

    const resumeDate = input.resumeDate ?? new Date();
    const nextEligible = computeResumeEligibleMonthKey(
      resumeDate,
      sub.firstEligibleMonthKey
    );

    const before = {
      status: sub.status,
      nextEligibleMonthKey: sub.nextEligibleMonthKey,
    };

    sub.status = SubscriptionStatus.ACTIVE;
    sub.resumedAt = resumeDate;
    sub.nextEligibleMonthKey =
      compareMonthKey(nextEligible, sub.nextEligibleMonthKey) >= 0
        ? nextEligible
        : sub.nextEligibleMonthKey;
    sub.updatedBy = new Types.ObjectId(actorUid);
    await sub.save();

    await AuditLogService.record({
      orgId,
      actorUid,
      actorRole,
      action: 'SUBSCRIPTION_RESUMED',
      entityType: 'Subscription',
      entityId: String(sub._id),
      beforeSnapshot: before,
      afterSnapshot: {
        status: sub.status,
        resumedAt: sub.resumedAt,
        nextEligibleMonthKey: sub.nextEligibleMonthKey,
      },
      reason: input.reason,
      correlationId,
    });

    return sub.toObject();
  }

  static async cancel(
    orgId: Types.ObjectId,
    subscriptionId: string,
    input: LifecycleInput,
    actorUid: string,
    actorRole: string,
    correlationId?: string
  ) {
    if (!Types.ObjectId.isValid(subscriptionId)) {
      throw new ValidationError('Invalid subscriptionId');
    }

    const sub = await SubscriptionModel.findOne({
      _id: new Types.ObjectId(subscriptionId),
      orgId,
    }).exec();

    if (!sub) {
      throw new NotFoundError('Subscription not found');
    }
    if (sub.status === SubscriptionStatus.CANCELLED) {
      throw new ConflictError('Subscription is already cancelled');
    }

    const beforeStatus = sub.status;
    sub.status = SubscriptionStatus.CANCELLED;
    sub.cancelledAt = new Date();
    sub.cancellationReason = input.reason;
    sub.updatedBy = new Types.ObjectId(actorUid);
    await sub.save();

    await AuditLogService.record({
      orgId,
      actorUid,
      actorRole,
      action: 'SUBSCRIPTION_CANCELLED',
      entityType: 'Subscription',
      entityId: String(sub._id),
      beforeSnapshot: { status: beforeStatus },
      afterSnapshot: {
        status: sub.status,
        cancelledAt: sub.cancelledAt,
        cancellationReason: sub.cancellationReason,
      },
      reason: input.reason,
      correlationId,
    });

    return sub.toObject();
  }
}
