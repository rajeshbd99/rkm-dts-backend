import mongoose, { ClientSession, Types } from 'mongoose';
import { z } from 'zod';
import {
  ConflictError,
  NotFoundError,
  PeriodLockedError,
  ValidationError,
} from '../errors/AppError';
import { PeriodLockModel, PeriodLockStatus } from '../models/PeriodLock.model';
import {
  closePeriodSchema,
  reopenPeriodSchema,
} from '../validators/financialControl.validator';
import { AuditLogService } from './AuditLogService';

type ClosePeriodInput = z.infer<typeof closePeriodSchema>;
type ReopenPeriodInput = z.infer<typeof reopenPeriodSchema>;

export class PeriodLockService {
  static async assertPeriodOpen(
    orgId: Types.ObjectId,
    targetDate: Date,
    session?: ClientSession
  ): Promise<void> {
    const query = PeriodLockModel.findOne({
      orgId,
      status: PeriodLockStatus.CLOSED,
      periodStart: { $lte: targetDate },
      periodEnd: { $gte: targetDate },
    }).lean();

    if (session) {
      query.session(session);
    }

    const lockedPeriod = await query.exec();
    if (lockedPeriod) {
      throw new PeriodLockedError(
        'Operation blocked: target date falls within a closed financial period'
      );
    }
  }

  static async closePeriod(
    orgId: Types.ObjectId,
    input: ClosePeriodInput,
    actorUid: string,
    actorRole: string,
    correlationId?: string
  ) {
    if (input.periodStart > input.periodEnd) {
      throw new ValidationError('periodStart must be before or equal to periodEnd');
    }

    const session = await mongoose.startSession();
    try {
      let createdLock: unknown = null;
      await session.withTransaction(
        async () => {
          const overlapping = await PeriodLockModel.findOne({
            orgId,
            status: PeriodLockStatus.CLOSED,
            periodStart: { $lte: input.periodEnd },
            periodEnd: { $gte: input.periodStart },
          })
            .session(session)
            .lean()
            .exec();

          if (overlapping) {
            throw new ConflictError(
              'An overlapping closed financial period already exists'
            );
          }

          const now = new Date();
          const [lockDoc] = await PeriodLockModel.create(
            [
              {
                orgId,
                periodStart: input.periodStart,
                periodEnd: input.periodEnd,
                status: PeriodLockStatus.CLOSED,
                closedBy: new Types.ObjectId(actorUid),
                closedAt: now,
                reason: input.reason,
              },
            ],
            { session }
          );

          await AuditLogService.record({
            orgId,
            actorUid,
            actorRole,
            action: 'PERIOD_CLOSED',
            entityType: 'PeriodLock',
            entityId: String(lockDoc._id),
            reason: input.reason,
            correlationId,
            session,
            afterSnapshot: {
              periodStart: input.periodStart,
              periodEnd: input.periodEnd,
              status: PeriodLockStatus.CLOSED,
            },
          });

          createdLock = lockDoc.toObject();
        },
        {
          readConcern: { level: 'snapshot' },
          writeConcern: { w: 'majority' },
        }
      );

      return createdLock;
    } finally {
      await session.endSession();
    }
  }

  static async reopenPeriod(
    orgId: Types.ObjectId,
    lockId: string,
    input: ReopenPeriodInput,
    actorUid: string,
    actorRole: string,
    correlationId?: string
  ) {
    if (!Types.ObjectId.isValid(lockId)) {
      throw new ValidationError('Invalid period lock ID');
    }

    const session = await mongoose.startSession();
    try {
      let updatedLock: unknown = null;
      await session.withTransaction(
        async () => {
          const lock = await PeriodLockModel.findOne({
            _id: new Types.ObjectId(lockId),
            orgId,
          })
            .session(session)
            .exec();

          if (!lock) {
            throw new NotFoundError('Period lock not found');
          }
          if (lock.status === PeriodLockStatus.OPEN) {
            throw new ConflictError('Financial period is already open');
          }

          const beforeStatus = lock.status;
          lock.status = PeriodLockStatus.OPEN;
          lock.reopenedBy = new Types.ObjectId(actorUid);
          lock.reopenedAt = new Date();
          lock.reason = input.reason;
          await lock.save({ session });

          await AuditLogService.record({
            orgId,
            actorUid,
            actorRole,
            action: 'PERIOD_REOPENED',
            entityType: 'PeriodLock',
            entityId: String(lock._id),
            reason: input.reason,
            correlationId,
            session,
            beforeSnapshot: { status: beforeStatus },
            afterSnapshot: {
              status: PeriodLockStatus.OPEN,
              reopenedAt: lock.reopenedAt,
            },
          });

          updatedLock = lock.toObject();
        },
        {
          readConcern: { level: 'snapshot' },
          writeConcern: { w: 'majority' },
        }
      );

      return updatedLock;
    } finally {
      await session.endSession();
    }
  }

  static async list(orgId: Types.ObjectId) {
    return PeriodLockModel.find({ orgId })
      .populate('closedBy', 'name email')
      .populate('reopenedBy', 'name email')
      .sort({ periodStart: -1, createdAt: -1 })
      .lean()
      .exec();
  }
}
