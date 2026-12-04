import crypto from 'crypto';
import os from 'os';
import { Types } from 'mongoose';
import { z } from 'zod';
import { OrgStatus } from '../constants/roles';
import { ValidationError } from '../errors/AppError';
import { DonorModel } from '../models/Donor.model';
import {
  JobExecutionLogModel,
  JobExecutionStatus,
} from '../models/JobExecutionLog.model';
import { JobLockModel } from '../models/JobLock.model';
import { MonthlyDueModel, MonthlyDueStatus } from '../models/MonthlyDue.model';
import { OrganizationModel } from '../models/Organization.model';
import {
  SubscriptionModel,
  SubscriptionStatus,
} from '../models/Subscription.model';
import { SubscriptionAmountHistoryModel } from '../models/SubscriptionAmountHistory.model';
import {
  compareMonthKey,
  computeDueTimestamps,
  enumerateMonthKeys,
  getNextMonthKey,
  isDueOverdue,
  toDhakaParts,
} from '../utils/bdCalendar';
import { listMonthlyDuesQuerySchema } from '../validators/monthly.validator';
import { AssignmentService } from './AssignmentService';

type ListDuesQuery = z.infer<typeof listMonthlyDuesQuerySchema>;

const DEFAULT_LOCK_TTL_MS = 120_000;

function getInstanceId(): string {
  return `${os.hostname()}-${process.pid}-${crypto.randomUUID().slice(0, 8)}`;
}

export async function resolveEffectiveAmountPaisa(
  orgId: Types.ObjectId,
  subscriptionId: Types.ObjectId,
  monthKey: string,
  fallbackAmountPaisa: number
): Promise<number> {
  const entry = await SubscriptionAmountHistoryModel.findOne({
    orgId,
    subscriptionId,
    effectiveFromMonthKey: { $lte: monthKey },
  })
    .sort({ effectiveFromMonthKey: -1, changedAt: -1 })
    .lean()
    .exec();

  return entry ? entry.newAmountPaisa : fallbackAmountPaisa;
}

export class DueGenerationService {
  private static async acquireLock(
    lockKey: string,
    ownerInstanceId: string,
    ttlMs = DEFAULT_LOCK_TTL_MS
  ): Promise<boolean> {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlMs);

    try {
      const lock = await JobLockModel.findOneAndUpdate(
        {
          lockKey,
          $or: [
            { expiresAt: { $lte: now } },
            { ownerInstanceId },
          ],
        },
        {
          $set: {
            lockKey,
            ownerInstanceId,
            lockedAt: now,
            expiresAt,
          },
        },
        { upsert: true, new: true }
      ).exec();

      return Boolean(lock);
    } catch (err: unknown) {
      const mongoErr = err as { code?: number };
      if (mongoErr.code === 11000) {
        return false;
      }
      throw err;
    }
  }

  private static async releaseLock(
    lockKey: string,
    ownerInstanceId: string
  ): Promise<void> {
    await JobLockModel.deleteOne({ lockKey, ownerInstanceId }).exec();
  }

  static async runForOrganization(
    orgId: Types.ObjectId,
    options?: {
      upToMonthKey?: string;
      dueDay?: number;
      now?: Date;
      triggeredBy?: 'STARTUP_CATCHUP' | 'MANUAL_ADMIN' | 'SCHEDULED';
      ownerInstanceId?: string;
    }
  ) {
    const now = options?.now ?? new Date();
    const targetMonthKey =
      options?.upToMonthKey ?? toDhakaParts(now).monthKey;
    const dueDay = options?.dueDay ?? 5;
    const triggeredBy = options?.triggeredBy ?? 'MANUAL_ADMIN';
    const ownerInstanceId = options?.ownerInstanceId ?? getInstanceId();
    const lockKey = `DUE_GENERATION:${orgId.toString()}`;

    const acquired = await this.acquireLock(lockKey, ownerInstanceId);
    if (!acquired) {
      return {
        acquired: false,
        reason: 'LOCKED_BY_ANOTHER_INSTANCE',
        targetMonthKey,
        processedSubscriptions: 0,
        createdDuesCount: 0,
        skippedExistingCount: 0,
      };
    }

    const jobLog = await JobExecutionLogModel.create({
      jobName: 'MONTHLY_DUE_GENERATION',
      orgId,
      targetMonthKey,
      status: JobExecutionStatus.RUNNING,
      triggeredBy,
      ownerInstanceId,
      startedAt: now,
    });

    let processedSubscriptions = 0;
    let createdDuesCount = 0;
    let skippedExistingCount = 0;

    try {
      const activeSubs = await SubscriptionModel.find({
        orgId,
        status: SubscriptionStatus.ACTIVE,
      })
        .lean()
        .exec();

      for (const sub of activeSubs) {
        processedSubscriptions += 1;
        const startCursor =
          compareMonthKey(
            sub.nextEligibleMonthKey,
            sub.firstEligibleMonthKey
          ) >= 0
            ? sub.nextEligibleMonthKey
            : sub.firstEligibleMonthKey;

        const months = enumerateMonthKeys(startCursor, targetMonthKey);
        if (months.length === 0) {
          continue;
        }

        const donor = await DonorModel.findOne({ _id: sub.donorId, orgId })
          .lean()
          .exec();
        if (!donor) {
          continue;
        }

        for (const monthKey of months) {
          const amountPaisa = await resolveEffectiveAmountPaisa(
            orgId,
            sub._id,
            monthKey,
            sub.monthlyAmountPaisa
          );
          const { dueDate, overdueStartsAt } = computeDueTimestamps(
            monthKey,
            dueDay
          );

          try {
            await MonthlyDueModel.create({
              orgId,
              subscriptionId: sub._id,
              donorId: sub.donorId,
              monthKey,
              dueDate,
              overdueStartsAt,
              originalAmountPaisa: amountPaisa,
              waivedAmountPaisa: 0,
              netAmountPaisa: amountPaisa,
              paidAmountPaisa: 0,
              remainingBalancePaisa: amountPaisa,
              status: MonthlyDueStatus.UNPAID,
              donorSnapshot: {
                donorCode: donor.donorCode,
                name: donor.name,
                phone: donor.phone ?? null,
              },
              subscriptionSnapshot: {
                subscriptionCode: sub.subscriptionCode,
                collectorId: sub.collectorId ?? null,
              },
              generatedAt: now,
              generatedByJobId: jobLog._id,
            });
            createdDuesCount += 1;
          } catch (err: unknown) {
            const mongoErr = err as { code?: number };
            if (mongoErr.code === 11000) {
              skippedExistingCount += 1;
            } else {
              throw err;
            }
          }
        }

        const nextCursor = getNextMonthKey(targetMonthKey);
        if (compareMonthKey(nextCursor, sub.nextEligibleMonthKey) > 0) {
          await SubscriptionModel.updateOne(
            { _id: sub._id, orgId },
            { $set: { nextEligibleMonthKey: nextCursor } }
          ).exec();
        }
      }

      jobLog.status = JobExecutionStatus.COMPLETED;
      jobLog.completedAt = new Date();
      jobLog.processedSubscriptions = processedSubscriptions;
      jobLog.createdDuesCount = createdDuesCount;
      jobLog.skippedExistingCount = skippedExistingCount;
      await jobLog.save();

      return {
        acquired: true,
        jobId: String(jobLog._id),
        targetMonthKey,
        processedSubscriptions,
        createdDuesCount,
        skippedExistingCount,
      };
    } catch (err) {
      jobLog.status = JobExecutionStatus.FAILED;
      jobLog.completedAt = new Date();
      jobLog.errorMessage =
        err instanceof Error ? err.message : 'Unknown due generation error';
      await jobLog.save();
      throw err;
    } finally {
      await this.releaseLock(lockKey, ownerInstanceId);
    }
  }

  static async runCatchUpAllActiveOrgs(now = new Date()) {
    const activeOrgs = await OrganizationModel.find({
      status: OrgStatus.ACTIVE,
    })
      .select('_id')
      .lean()
      .exec();

    const results = [];
    for (const org of activeOrgs) {
      const res = await this.runForOrganization(org._id, {
        now,
        triggeredBy: 'STARTUP_CATCHUP',
      });
      results.push({ orgId: String(org._id), ...res });
    }
    return results;
  }

  static async listDues(
    orgId: Types.ObjectId,
    query: ListDuesQuery,
    now = new Date(),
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
    if (query.subscriptionId) {
      if (!Types.ObjectId.isValid(query.subscriptionId)) {
        throw new ValidationError('Invalid subscriptionId');
      }
      filter.subscriptionId = new Types.ObjectId(query.subscriptionId);
    }
    if (query.monthKey) {
      filter.monthKey = query.monthKey;
    }
    if (query.status) {
      filter.status = query.status;
    }
    if (query.overdueOnly) {
      filter.remainingBalancePaisa = { $gt: 0 };
      filter.overdueStartsAt = { $lte: now };
    }

    const skip = (query.page - 1) * query.limit;
    const [rawItems, total] = await Promise.all([
      MonthlyDueModel.find(filter)
        .sort({ monthKey: 1, createdAt: 1 })
        .skip(skip)
        .limit(query.limit)
        .lean()
        .exec(),
      MonthlyDueModel.countDocuments(filter).exec(),
    ]);

    const items = rawItems.map((due) => ({
      ...due,
      isOverdue: isDueOverdue(
        due.remainingBalancePaisa,
        due.overdueStartsAt,
        now
      ),
    }));

    return {
      items,
      total,
      page: query.page,
      limit: query.limit,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    };
  }
}
