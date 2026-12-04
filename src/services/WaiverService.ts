import mongoose, { Types } from 'mongoose';
import { z } from 'zod';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../errors/AppError';
import { MonthlyDueModel, MonthlyDueStatus } from '../models/MonthlyDue.model';
import { WaiverModel } from '../models/Waiver.model';
import { computeRequestHash } from '../utils/idempotency';
import { assertPositivePaisa, bdtToPaisa } from '../utils/money';
import {
  createWaiverSchema,
  listWaiversQuerySchema,
} from '../validators/financialControl.validator';
import { AuditLogService } from './AuditLogService';
import { PeriodLockService } from './PeriodLockService';

type CreateWaiverInput = z.infer<typeof createWaiverSchema>;
type ListWaiversQuery = z.infer<typeof listWaiversQuerySchema>;

export class WaiverService {
  static async approveWaiver(
    orgId: Types.ObjectId,
    input: CreateWaiverInput,
    actorUid: string,
    actorRole: string,
    correlationId?: string
  ) {
    if (!Types.ObjectId.isValid(input.monthlyDueId)) {
      throw new ValidationError('Invalid monthlyDueId');
    }

    let waivedAmountPaisa: number;
    try {
      waivedAmountPaisa = bdtToPaisa(input.waivedAmountBdt);
      assertPositivePaisa(waivedAmountPaisa, 'Waived amount');
    } catch (err) {
      throw new ValidationError(
        err instanceof Error ? err.message : 'Invalid waiver amount'
      );
    }

    const requestHash = computeRequestHash({
      operation: 'WAIVER_APPROVE',
      orgId: orgId.toString(),
      monthlyDueId: input.monthlyDueId,
      waivedAmountPaisa,
      reason: input.reason,
    });

    const existing = await WaiverModel.findOne({
      orgId,
      idempotencyKey: input.idempotencyKey,
    })
      .lean()
      .exec();

    if (existing) {
      if (existing.requestHash !== requestHash) {
        throw new ConflictError(
          'Idempotency key already used with a different waiver payload',
          'IDEMPOTENCY_CONFLICT'
        );
      }
      return { waiver: existing, idempotentReplay: true };
    }

    const session = await mongoose.startSession();
    try {
      let result: { waiver: unknown; idempotentReplay: boolean } | null = null;

      await session.withTransaction(
        async () => {
          const due = await MonthlyDueModel.findOne({
            _id: new Types.ObjectId(input.monthlyDueId),
            orgId,
          })
            .session(session)
            .exec();

          if (!due) {
            throw new NotFoundError('Monthly due not found in this organization');
          }

          await PeriodLockService.assertPeriodOpen(orgId, due.dueDate, session);

          if (due.remainingBalancePaisa <= 0) {
            throw new ConflictError('Monthly due has no remaining balance to waive');
          }

          if (waivedAmountPaisa > due.remainingBalancePaisa) {
            throw new ValidationError(
              'Waiver amount cannot exceed eligible remaining balance'
            );
          }

          const remainingBefore = due.remainingBalancePaisa;
          const prevWaived = due.waivedAmountPaisa;
          const remainingAfter = remainingBefore - waivedAmountPaisa;

          due.waivedAmountPaisa = prevWaived + waivedAmountPaisa;
          due.netAmountPaisa = due.originalAmountPaisa - due.waivedAmountPaisa;
          due.remainingBalancePaisa = remainingAfter;

          if (remainingAfter === 0) {
            due.status =
              due.paidAmountPaisa > 0
                ? MonthlyDueStatus.PAID
                : MonthlyDueStatus.WAIVED;
          } else if (due.paidAmountPaisa > 0) {
            due.status = MonthlyDueStatus.PARTIAL;
          }

          await due.save({ session });

          const now = new Date();
          const [waiverDoc] = await WaiverModel.create(
            [
              {
                orgId,
                monthlyDueId: due._id,
                subscriptionId: due.subscriptionId,
                donorId: due.donorId,
                monthKey: due.monthKey,
                originalAmountPaisa: due.originalAmountPaisa,
                previouslyWaivedPaisa: prevWaived,
                waivedAmountPaisa,
                remainingBalanceBeforePaisa: remainingBefore,
                remainingBalanceAfterPaisa: remainingAfter,
                reason: input.reason,
                approvedBy: new Types.ObjectId(actorUid),
                approvedAt: now,
                idempotencyKey: input.idempotencyKey,
                requestHash,
              },
            ],
            { session }
          );

          await AuditLogService.record({
            orgId,
            actorUid,
            actorRole,
            action: 'WAIVER_APPROVED',
            entityType: 'MonthlyDue',
            entityId: String(due._id),
            reason: input.reason,
            correlationId,
            session,
            beforeSnapshot: {
              waivedAmountPaisa: prevWaived,
              remainingBalancePaisa: remainingBefore,
            },
            afterSnapshot: {
              waivedAmountPaisa: due.waivedAmountPaisa,
              remainingBalancePaisa: remainingAfter,
              waiverId: String(waiverDoc._id),
            },
          });

          result = {
            waiver: waiverDoc.toObject(),
            idempotentReplay: false,
          };
        },
        {
          readConcern: { level: 'snapshot' },
          writeConcern: { w: 'majority' },
        }
      );

      return result!;
    } catch (err: unknown) {
      const mongoErr = err as { code?: number };
      if (mongoErr.code === 11000) {
        const raced = await WaiverModel.findOne({
          orgId,
          idempotencyKey: input.idempotencyKey,
        })
          .lean()
          .exec();
        if (raced) {
          if (raced.requestHash !== requestHash) {
            throw new ConflictError(
              'Idempotency key already used with a different waiver payload',
              'IDEMPOTENCY_CONFLICT'
            );
          }
          return { waiver: raced, idempotentReplay: true };
        }
      }
      throw err;
    } finally {
      await session.endSession();
    }
  }

  static async list(orgId: Types.ObjectId, query: ListWaiversQuery) {
    const filter: Record<string, unknown> = { orgId };
    if (query.donorId) {
      if (!Types.ObjectId.isValid(query.donorId)) {
        throw new ValidationError('Invalid donorId');
      }
      filter.donorId = new Types.ObjectId(query.donorId);
    }
    if (query.monthlyDueId) {
      if (!Types.ObjectId.isValid(query.monthlyDueId)) {
        throw new ValidationError('Invalid monthlyDueId');
      }
      filter.monthlyDueId = new Types.ObjectId(query.monthlyDueId);
    }

    const skip = (query.page - 1) * query.limit;
    const [items, total] = await Promise.all([
      WaiverModel.find(filter)
        .populate('donorId', 'donorCode name')
        .populate('approvedBy', 'name email')
        .sort({ approvedAt: -1 })
        .skip(skip)
        .limit(query.limit)
        .lean()
        .exec(),
      WaiverModel.countDocuments(filter).exec(),
    ]);

    return {
      items,
      total,
      page: query.page,
      limit: query.limit,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    };
  }
}
