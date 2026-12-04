import mongoose, { ClientSession, Types } from 'mongoose';
import { z } from 'zod';
import {
  ConflictError,
  NotFoundError,
  PeriodLockedError,
  ValidationError,
} from '../errors/AppError';
import { IdempotencyRecordModel } from '../models/IdempotencyRecord.model';
import { PeriodLockModel, PeriodLockStatus } from '../models/PeriodLock.model';
import { PeriodLockGuardModel } from '../models/PeriodLockGuard.model';
import { computeRequestHash } from '../utils/idempotency';
import {
  closePeriodSchema,
  reopenPeriodSchema,
} from '../validators/financialControl.validator';
import { AuditLogService } from './AuditLogService';

type ClosePeriodInput = z.infer<typeof closePeriodSchema>;
type ReopenPeriodInput = z.infer<typeof reopenPeriodSchema>;

export class PeriodLockService {
  private static async touchGuard(
    orgId: Types.ObjectId,
    session: ClientSession
  ): Promise<void> {
    try {
      await PeriodLockGuardModel.updateOne(
        { orgId },
        { $inc: { guardVersion: 1 } },
        { upsert: true, session }
      ).exec();
    } catch (err: unknown) {
      const mongoErr = err as { code?: number };
      if (mongoErr.code === 11000) {
        await PeriodLockGuardModel.updateOne(
          { orgId },
          { $inc: { guardVersion: 1 } },
          { session }
        ).exec();
        return;
      }
      throw err;
    }
  }

  static async assertPeriodOpen(
    orgId: Types.ObjectId,
    targetDate: Date,
    session?: ClientSession
  ): Promise<void> {
    if (session) {
      await this.touchGuard(orgId, session);
    }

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

    const requestHash = computeRequestHash({
      operation: 'PERIOD_CLOSE',
      orgId: orgId.toString(),
      periodStart: input.periodStart.toISOString(),
      periodEnd: input.periodEnd.toISOString(),
      reason: input.reason,
    });

    if (input.idempotencyKey) {
      const existing = await IdempotencyRecordModel.findOne({
        orgId,
        scope: 'period:close',
        idempotencyKey: input.idempotencyKey,
      })
        .lean()
        .exec();

      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new ConflictError(
            'Idempotency key already used with a different period close payload',
            'IDEMPOTENCY_CONFLICT'
          );
        }
        return { ...existing.responseBody, idempotentReplay: true };
      }
    }

    const session = await mongoose.startSession();
    try {
      let createdLock: Record<string, unknown> | null = null;
      await session.withTransaction(
        async () => {
          await this.touchGuard(orgId, session);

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

          createdLock = lockDoc.toObject() as unknown as Record<string, unknown>;

          if (input.idempotencyKey) {
            await IdempotencyRecordModel.create(
              [
                {
                  orgId,
                  scope: 'period:close',
                  idempotencyKey: input.idempotencyKey,
                  requestHash,
                  responseBody: createdLock,
                },
              ],
              { session }
            );
          }
        },
        {
          readConcern: { level: 'snapshot' },
          writeConcern: { w: 'majority' },
        }
      );

      return createdLock!;
    } catch (err: unknown) {
      const mongoErr = err as { code?: number };
      if (mongoErr.code === 11000 && input.idempotencyKey) {
        const raced = await IdempotencyRecordModel.findOne({
          orgId,
          scope: 'period:close',
          idempotencyKey: input.idempotencyKey,
        })
          .lean()
          .exec();
        if (raced) {
          if (raced.requestHash !== requestHash) {
            throw new ConflictError(
              'Idempotency key already used with a different period close payload',
              'IDEMPOTENCY_CONFLICT'
            );
          }
          return { ...raced.responseBody, idempotentReplay: true };
        }
      }
      throw err;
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

    const requestHash = computeRequestHash({
      operation: 'PERIOD_REOPEN',
      orgId: orgId.toString(),
      lockId,
      reason: input.reason,
    });

    if (input.idempotencyKey) {
      const existing = await IdempotencyRecordModel.findOne({
        orgId,
        scope: 'period:reopen',
        idempotencyKey: input.idempotencyKey,
      })
        .lean()
        .exec();

      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new ConflictError(
            'Idempotency key already used with a different period reopen payload',
            'IDEMPOTENCY_CONFLICT'
          );
        }
        return { ...existing.responseBody, idempotentReplay: true };
      }
    }

    const session = await mongoose.startSession();
    try {
      let updatedLock: Record<string, unknown> | null = null;
      await session.withTransaction(
        async () => {
          await this.touchGuard(orgId, session);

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

          updatedLock = lock.toObject() as unknown as Record<string, unknown>;

          if (input.idempotencyKey) {
            await IdempotencyRecordModel.create(
              [
                {
                  orgId,
                  scope: 'period:reopen',
                  idempotencyKey: input.idempotencyKey,
                  requestHash,
                  responseBody: updatedLock,
                },
              ],
              { session }
            );
          }
        },
        {
          readConcern: { level: 'snapshot' },
          writeConcern: { w: 'majority' },
        }
      );

      return updatedLock!;
    } catch (err: unknown) {
      const mongoErr = err as { code?: number };
      if (mongoErr.code === 11000 && input.idempotencyKey) {
        const raced = await IdempotencyRecordModel.findOne({
          orgId,
          scope: 'period:reopen',
          idempotencyKey: input.idempotencyKey,
        })
          .lean()
          .exec();
        if (raced) {
          if (raced.requestHash !== requestHash) {
            throw new ConflictError(
              'Idempotency key already used with a different period reopen payload',
              'IDEMPOTENCY_CONFLICT'
            );
          }
          return { ...raced.responseBody, idempotentReplay: true };
        }
      }
      throw err;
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
