import mongoose, { Types } from 'mongoose';
import { z } from 'zod';
import { OrgRole } from '../constants/roles';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../errors/AppError';
import { nextOrgSequence } from '../models/Counter.model';
import { IdempotencyRecordModel } from '../models/IdempotencyRecord.model';
import { PaymentModel, PaymentStatus } from '../models/Payment.model';
import { SettlementModel, SettlementStatus } from '../models/Settlement.model';
import { computeRequestHash } from '../utils/idempotency';
import { assertNonNegativePaisa, bdtToPaisa } from '../utils/money';
import {
  listSettlementsQuerySchema,
  reviewSettlementSchema,
  submitSettlementSchema,
} from '../validators/settlement.validator';
import { AuditLogService } from './AuditLogService';
import { PeriodLockService } from './PeriodLockService';

type SubmitSettlementInput = z.infer<typeof submitSettlementSchema>;
type ReviewSettlementInput = z.infer<typeof reviewSettlementSchema>;
type ListSettlementsQuery = z.infer<typeof listSettlementsQuerySchema>;

export class SettlementService {
  static async submit(
    orgId: Types.ObjectId,
    input: SubmitSettlementInput,
    actorUid: string,
    actorRole: string,
    correlationId?: string,
    simulatePostClaimFailure = false
  ) {
    if (input.periodStart > input.periodEnd) {
      throw new ValidationError('periodStart must be before or equal to periodEnd');
    }

    const collectorIdStr =
      actorRole === OrgRole.MODERATOR
        ? actorUid
        : input.collectorId ?? actorUid;

    if (!Types.ObjectId.isValid(collectorIdStr)) {
      throw new ValidationError('Invalid collectorId');
    }
    const collectorId = new Types.ObjectId(collectorIdStr);

    let handedOverAmountPaisa: number;
    try {
      handedOverAmountPaisa = bdtToPaisa(input.handedOverAmountBdt);
      assertNonNegativePaisa(handedOverAmountPaisa, 'Handed-over amount');
    } catch (err) {
      throw new ValidationError(
        err instanceof Error ? err.message : 'Invalid handedOverAmountBdt'
      );
    }

    const requestHash = computeRequestHash({
      operation: 'SETTLEMENT_SUBMIT',
      orgId: orgId.toString(),
      collectorId: collectorIdStr,
      periodStart: input.periodStart.toISOString(),
      periodEnd: input.periodEnd.toISOString(),
      handedOverAmountPaisa,
      receiverName: input.receiverName,
      notes: input.notes ?? null,
    });

    const existing = await SettlementModel.findOne({
      orgId,
      idempotencyKey: input.idempotencyKey,
    })
      .lean()
      .exec();

    if (existing) {
      if (existing.requestHash !== requestHash) {
        throw new ConflictError(
          'Idempotency key already used with a different settlement payload',
          'IDEMPOTENCY_CONFLICT'
        );
      }
      return { settlement: existing, idempotentReplay: true };
    }

    const session = await mongoose.startSession();
    try {
      let result: { settlement: unknown; idempotentReplay: boolean } | null =
        null;

      await session.withTransaction(
        async () => {
          await PeriodLockService.assertPeriodOpen(
            orgId,
            input.periodEnd,
            session
          );

          const eligiblePayments = await PaymentModel.find({
            orgId,
            collectorId,
            isCash: true,
            status: PaymentStatus.FINALIZED,
            settlementId: null,
            transactionDate: {
              $gte: input.periodStart,
              $lte: input.periodEnd,
            },
          })
            .session(session)
            .lean()
            .exec();

          if (eligiblePayments.length === 0) {
            throw new ConflictError(
              'No unsettled cash payments found for this collector in the selected period'
            );
          }

          const paymentIds = eligiblePayments.map((p) => p._id);
          const recordedTotalPaisa = eligiblePayments.reduce(
            (sum, p) => sum + p.amountPaisa,
            0
          );
          const discrepancyPaisa = handedOverAmountPaisa - recordedTotalPaisa;

          const seq = await nextOrgSequence(orgId, 'STL', session);
          const settlementCode = `STL-${String(seq).padStart(5, '0')}`;
          const settlementId = new Types.ObjectId();

          const updateRes = await PaymentModel.updateMany(
            {
              _id: { $in: paymentIds },
              orgId,
              settlementId: null,
              status: PaymentStatus.FINALIZED,
            },
            { $set: { settlementId } },
            { session }
          ).exec();

          if (updateRes.modifiedCount !== paymentIds.length) {
            throw new ConflictError(
              'Concurrent settlement conflict: some payments were already claimed'
            );
          }

          const [settlementDoc] = await SettlementModel.create(
            [
              {
                _id: settlementId,
                orgId,
                settlementCode,
                collectorId,
                periodStart: input.periodStart,
                periodEnd: input.periodEnd,
                paymentIds,
                recordedTotalPaisa,
                handedOverAmountPaisa,
                discrepancyPaisa,
                receiverName: input.receiverName,
                notes: input.notes,
                status: SettlementStatus.PENDING,
                submittedBy: new Types.ObjectId(actorUid),
                submittedAt: new Date(),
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
            action: 'SETTLEMENT_SUBMITTED',
            entityType: 'Settlement',
            entityId: String(settlementDoc._id),
            correlationId,
            session,
            afterSnapshot: {
              settlementCode,
              recordedTotalPaisa,
              handedOverAmountPaisa,
              discrepancyPaisa,
              paymentCount: paymentIds.length,
            },
          });

          if (simulatePostClaimFailure) {
            throw new Error('SIMULATED_SETTLEMENT_ROLLBACK');
          }

          result = {
            settlement: settlementDoc.toObject(),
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
        const raced = await SettlementModel.findOne({
          orgId,
          idempotencyKey: input.idempotencyKey,
        })
          .lean()
          .exec();
        if (raced) {
          if (raced.requestHash !== requestHash) {
            throw new ConflictError(
              'Idempotency key already used with a different settlement payload',
              'IDEMPOTENCY_CONFLICT'
            );
          }
          return { settlement: raced, idempotentReplay: true };
        }
      }
      throw err;
    } finally {
      await session.endSession();
    }
  }

  static async approve(
    orgId: Types.ObjectId,
    settlementId: string,
    input: ReviewSettlementInput,
    actorUid: string,
    actorRole: string,
    correlationId?: string
  ) {
    if (!Types.ObjectId.isValid(settlementId)) {
      throw new ValidationError('Invalid settlementId');
    }

    const requestHash = computeRequestHash({
      operation: 'SETTLEMENT_APPROVE',
      orgId: orgId.toString(),
      settlementId,
      reason: input.reason,
    });

    const existing = await IdempotencyRecordModel.findOne({
      orgId,
      scope: 'settlement:approve',
      idempotencyKey: input.idempotencyKey,
    })
      .lean()
      .exec();

    if (existing) {
      if (existing.requestHash !== requestHash) {
        throw new ConflictError(
          'Idempotency key already used with a different approval payload',
          'IDEMPOTENCY_CONFLICT'
        );
      }
      return { ...existing.responseBody, idempotentReplay: true };
    }

    const session = await mongoose.startSession();
    try {
      let updated: Record<string, unknown> | null = null;
      await session.withTransaction(
        async () => {
          const settlement = await SettlementModel.findOne({
            _id: new Types.ObjectId(settlementId),
            orgId,
          })
            .session(session)
            .exec();

          if (!settlement) throw new NotFoundError('Settlement not found');
          if (settlement.status !== SettlementStatus.PENDING) {
            throw new ConflictError(
              `Settlement is already ${settlement.status} and cannot be modified`
            );
          }

          await PeriodLockService.assertPeriodOpen(
            orgId,
            settlement.periodEnd,
            session
          );

          settlement.status = SettlementStatus.APPROVED;
          settlement.approvedBy = new Types.ObjectId(actorUid);
          settlement.approvedAt = new Date();
          settlement.reviewReason = input.reason;
          await settlement.save({ session });

          await AuditLogService.record({
            orgId,
            actorUid,
            actorRole,
            action: 'SETTLEMENT_APPROVED',
            entityType: 'Settlement',
            entityId: String(settlement._id),
            reason: input.reason,
            correlationId,
            session,
            beforeSnapshot: { status: SettlementStatus.PENDING },
            afterSnapshot: { status: SettlementStatus.APPROVED },
          });

          updated = settlement.toObject() as unknown as Record<string, unknown>;
          await IdempotencyRecordModel.create(
            [
              {
                orgId,
                scope: 'settlement:approve',
                idempotencyKey: input.idempotencyKey,
                requestHash,
                responseBody: updated,
              },
            ],
            { session }
          );
        },
        {
          readConcern: { level: 'snapshot' },
          writeConcern: { w: 'majority' },
        }
      );

      return updated!;
    } catch (err: unknown) {
      const mongoErr = err as { code?: number };
      if (mongoErr.code === 11000) {
        const raced = await IdempotencyRecordModel.findOne({
          orgId,
          scope: 'settlement:approve',
          idempotencyKey: input.idempotencyKey,
        })
          .lean()
          .exec();
        if (raced) {
          if (raced.requestHash !== requestHash) {
            throw new ConflictError(
              'Idempotency key already used with a different approval payload',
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

  static async reject(
    orgId: Types.ObjectId,
    settlementId: string,
    input: ReviewSettlementInput,
    actorUid: string,
    actorRole: string,
    correlationId?: string
  ) {
    if (!Types.ObjectId.isValid(settlementId)) {
      throw new ValidationError('Invalid settlementId');
    }

    const requestHash = computeRequestHash({
      operation: 'SETTLEMENT_REJECT',
      orgId: orgId.toString(),
      settlementId,
      reason: input.reason,
    });

    const existing = await IdempotencyRecordModel.findOne({
      orgId,
      scope: 'settlement:reject',
      idempotencyKey: input.idempotencyKey,
    })
      .lean()
      .exec();

    if (existing) {
      if (existing.requestHash !== requestHash) {
        throw new ConflictError(
          'Idempotency key already used with a different rejection payload',
          'IDEMPOTENCY_CONFLICT'
        );
      }
      return { ...existing.responseBody, idempotentReplay: true };
    }

    const session = await mongoose.startSession();
    try {
      let updated: Record<string, unknown> | null = null;
      await session.withTransaction(
        async () => {
          const settlement = await SettlementModel.findOne({
            _id: new Types.ObjectId(settlementId),
            orgId,
          })
            .session(session)
            .exec();

          if (!settlement) throw new NotFoundError('Settlement not found');
          if (settlement.status !== SettlementStatus.PENDING) {
            throw new ConflictError(
              `Settlement is already ${settlement.status} and cannot be modified`
            );
          }

          settlement.status = SettlementStatus.REJECTED;
          settlement.rejectedBy = new Types.ObjectId(actorUid);
          settlement.rejectedAt = new Date();
          settlement.reviewReason = input.reason;
          await settlement.save({ session });

          // Release claimed payments so collector can re-submit corrected settlement
          await PaymentModel.updateMany(
            {
              _id: { $in: settlement.paymentIds },
              orgId,
              settlementId: settlement._id,
            },
            { $set: { settlementId: null } },
            { session }
          ).exec();

          await AuditLogService.record({
            orgId,
            actorUid,
            actorRole,
            action: 'SETTLEMENT_REJECTED',
            entityType: 'Settlement',
            entityId: String(settlement._id),
            reason: input.reason,
            correlationId,
            session,
            beforeSnapshot: { status: SettlementStatus.PENDING },
            afterSnapshot: { status: SettlementStatus.REJECTED },
          });

          updated = settlement.toObject() as unknown as Record<string, unknown>;
          await IdempotencyRecordModel.create(
            [
              {
                orgId,
                scope: 'settlement:reject',
                idempotencyKey: input.idempotencyKey,
                requestHash,
                responseBody: updated,
              },
            ],
            { session }
          );
        },
        {
          readConcern: { level: 'snapshot' },
          writeConcern: { w: 'majority' },
        }
      );

      return updated!;
    } catch (err: unknown) {
      const mongoErr = err as { code?: number };
      if (mongoErr.code === 11000) {
        const raced = await IdempotencyRecordModel.findOne({
          orgId,
          scope: 'settlement:reject',
          idempotencyKey: input.idempotencyKey,
        })
          .lean()
          .exec();
        if (raced) {
          if (raced.requestHash !== requestHash) {
            throw new ConflictError(
              'Idempotency key already used with a different rejection payload',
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

  static async list(
    orgId: Types.ObjectId,
    query: ListSettlementsQuery,
    actorUid: string,
    actorRole: string
  ) {
    const filter: Record<string, unknown> = { orgId };
    if (actorRole === OrgRole.MODERATOR) {
      filter.collectorId = new Types.ObjectId(actorUid);
    } else if (query.collectorId) {
      if (!Types.ObjectId.isValid(query.collectorId)) {
        throw new ValidationError('Invalid collectorId');
      }
      filter.collectorId = new Types.ObjectId(query.collectorId);
    }
    if (query.status) {
      filter.status = query.status;
    }

    const skip = (query.page - 1) * query.limit;
    const [items, total] = await Promise.all([
      SettlementModel.find(filter)
        .populate('collectorId', 'name email')
        .populate('approvedBy', 'name email')
        .populate('rejectedBy', 'name email')
        .sort({ submittedAt: -1 })
        .skip(skip)
        .limit(query.limit)
        .lean()
        .exec(),
      SettlementModel.countDocuments(filter).exec(),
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
