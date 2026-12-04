import mongoose, { Types } from 'mongoose';
import { z } from 'zod';
import { OrgRole } from '../constants/roles';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../errors/AppError';
import {
  CorrectionEntityType,
  CorrectionRequestModel,
  CorrectionStatus,
} from '../models/CorrectionRequest.model';
import { IdempotencyRecordModel } from '../models/IdempotencyRecord.model';
import { MonthlyDueModel } from '../models/MonthlyDue.model';
import { OrganizationModel } from '../models/Organization.model';
import { PaymentModel } from '../models/Payment.model';
import { SubscriptionModel } from '../models/Subscription.model';
import { computeRequestHash } from '../utils/idempotency';
import { bdtToPaisa } from '../utils/money';
import {
  listCorrectionsQuerySchema,
  reviewCorrectionSchema,
  submitCorrectionSchema,
} from '../validators/financialControl.validator';
import { AuditLogService } from './AuditLogService';
import { PeriodLockService } from './PeriodLockService';

type SubmitCorrectionInput = z.infer<typeof submitCorrectionSchema>;
type ReviewCorrectionInput = z.infer<typeof reviewCorrectionSchema>;
type ListCorrectionsQuery = z.infer<typeof listCorrectionsQuerySchema>;

export class CorrectionService {
  static async submit(
    orgId: Types.ObjectId,
    input: SubmitCorrectionInput,
    actorUid: string,
    actorRole: string,
    correlationId?: string
  ) {
    if (!Types.ObjectId.isValid(input.entityId)) {
      throw new ValidationError('Invalid entityId');
    }

    const requestHash = computeRequestHash({
      operation: 'CORRECTION_SUBMIT',
      orgId: orgId.toString(),
      entityType: input.entityType,
      entityId: input.entityId,
      requestedChanges: input.requestedChanges,
      amountDeltaBdt: input.amountDeltaBdt ?? null,
      reason: input.reason,
    });

    if (input.idempotencyKey) {
      const existing = await IdempotencyRecordModel.findOne({
        orgId,
        scope: 'correction:submit',
        idempotencyKey: input.idempotencyKey,
      })
        .lean()
        .exec();
      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new ConflictError(
            'Idempotency key already used with a different correction payload',
            'IDEMPOTENCY_CONFLICT'
          );
        }
        return { ...existing.responseBody, idempotentReplay: true };
      }
    }

    const org = await OrganizationModel.findById(orgId).lean().exec();
    if (!org) throw new NotFoundError('Organization not found');

    const entityObjectId = new Types.ObjectId(input.entityId);
    let originalSnapshot: Record<string, unknown> | null = null;
    let targetDate = new Date();

    if (input.entityType === CorrectionEntityType.PAYMENT) {
      const payment = await PaymentModel.findOne({
        _id: entityObjectId,
        orgId,
      })
        .lean()
        .exec();
      if (!payment) throw new NotFoundError('Payment not found');
      targetDate = payment.transactionDate;
      originalSnapshot = {
        amountPaisa: payment.amountPaisa,
        paymentMethod: payment.paymentMethod,
        transactionReference: payment.transactionReference ?? null,
        notes: payment.notes ?? null,
        status: payment.status,
      };
    } else if (input.entityType === CorrectionEntityType.MONTHLY_DUE) {
      const due = await MonthlyDueModel.findOne({
        _id: entityObjectId,
        orgId,
      })
        .lean()
        .exec();
      if (!due) throw new NotFoundError('Monthly due not found');
      targetDate = due.dueDate;
      originalSnapshot = {
        originalAmountPaisa: due.originalAmountPaisa,
        netAmountPaisa: due.netAmountPaisa,
        remainingBalancePaisa: due.remainingBalancePaisa,
        status: due.status,
      };
    } else {
      const sub = await SubscriptionModel.findOne({
        _id: entityObjectId,
        orgId,
      })
        .lean()
        .exec();
      if (!sub) throw new NotFoundError('Subscription not found');
      originalSnapshot = {
        monthlyAmountPaisa: sub.monthlyAmountPaisa,
        reference: sub.reference ?? null,
        notes: sub.notes ?? null,
        status: sub.status,
      };
    }

    await PeriodLockService.assertPeriodOpen(orgId, targetDate);

    let amountDeltaPaisa = 0;
    if (input.amountDeltaBdt !== undefined) {
      try {
        amountDeltaPaisa = Math.abs(bdtToPaisa(input.amountDeltaBdt));
      } catch (err) {
        throw new ValidationError(
          err instanceof Error ? err.message : 'Invalid amountDeltaBdt'
        );
      }
    }

    const threshold =
      org.approvalThresholds?.highValueCorrectionPaisa ?? 5000000;
    const requiresSecondApproval = amountDeltaPaisa > threshold;
    const resolutionAction =
      amountDeltaPaisa > 0 && input.entityType === CorrectionEntityType.PAYMENT
        ? 'REVERSAL_AND_REENTRY_REQUIRED'
        : 'METADATA_UPDATE';

    const session = await mongoose.startSession();
    try {
      let created: Record<string, unknown> | null = null;
      await session.withTransaction(async () => {
        const [doc] = await CorrectionRequestModel.create(
          [
            {
              orgId,
              entityType: input.entityType,
              entityId: entityObjectId,
              originalSnapshot,
              requestedChanges: input.requestedChanges,
              amountDeltaPaisa,
              requiresSecondApproval,
              resolutionAction,
              reason: input.reason,
              status: CorrectionStatus.PENDING,
              requestedBy: new Types.ObjectId(actorUid),
              requestedAt: new Date(),
            },
          ],
          { session }
        );

        await AuditLogService.record({
          orgId,
          actorUid,
          actorRole,
          action: 'CORRECTION_REQUEST_SUBMITTED',
          entityType: 'CorrectionRequest',
          entityId: String(doc._id),
          reason: input.reason,
          correlationId,
          session,
          beforeSnapshot: originalSnapshot,
          afterSnapshot: {
            requestedChanges: input.requestedChanges,
            requiresSecondApproval,
            amountDeltaPaisa,
          },
        });

        created = doc.toObject() as unknown as Record<string, unknown>;

        if (input.idempotencyKey) {
          await IdempotencyRecordModel.create(
            [
              {
                orgId,
                scope: 'correction:submit',
                idempotencyKey: input.idempotencyKey,
                requestHash,
                responseBody: created,
              },
            ],
            { session }
          );
        }
      });

      return created!;
    } catch (err: unknown) {
      const mongoErr = err as { code?: number };
      if (mongoErr.code === 11000 && input.idempotencyKey) {
        const raced = await IdempotencyRecordModel.findOne({
          orgId,
          scope: 'correction:submit',
          idempotencyKey: input.idempotencyKey,
        })
          .lean()
          .exec();
        if (raced) {
          if (raced.requestHash !== requestHash) {
            throw new ConflictError(
              'Idempotency key already used with a different correction payload',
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

  static async approve(
    orgId: Types.ObjectId,
    requestId: string,
    input: ReviewCorrectionInput,
    actorUid: string,
    actorRole: string,
    correlationId?: string
  ) {
    if (!Types.ObjectId.isValid(requestId)) {
      throw new ValidationError('Invalid correction request ID');
    }

    const requestHash = computeRequestHash({
      operation: 'CORRECTION_APPROVE',
      orgId: orgId.toString(),
      requestId,
      reason: input.reason,
    });

    const existing = await IdempotencyRecordModel.findOne({
      orgId,
      scope: 'correction:approve',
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
          const reqDoc = await CorrectionRequestModel.findOne({
            _id: new Types.ObjectId(requestId),
            orgId,
          })
            .session(session)
            .exec();

          if (!reqDoc) throw new NotFoundError('Correction request not found');

          if (
            reqDoc.status !== CorrectionStatus.PENDING &&
            reqDoc.status !== CorrectionStatus.PENDING_SECOND_APPROVAL
          ) {
            throw new ConflictError(
              `Correction request is already ${reqDoc.status}`
            );
          }

          const now = new Date();
          const beforeStatus = reqDoc.status;

          if (
            reqDoc.status === CorrectionStatus.PENDING &&
            reqDoc.requiresSecondApproval
          ) {
            reqDoc.status = CorrectionStatus.PENDING_SECOND_APPROVAL;
            reqDoc.firstApprovedBy = new Types.ObjectId(actorUid);
            reqDoc.firstApprovedAt = now;
            reqDoc.firstApprovalReason = input.reason;
            await reqDoc.save({ session });

            await AuditLogService.record({
              orgId,
              actorUid,
              actorRole,
              action: 'CORRECTION_FIRST_APPROVAL',
              entityType: 'CorrectionRequest',
              entityId: String(reqDoc._id),
              reason: input.reason,
              correlationId,
              session,
              beforeSnapshot: { status: beforeStatus },
              afterSnapshot: { status: reqDoc.status },
            });

            updated = reqDoc.toObject() as unknown as Record<string, unknown>;
            await IdempotencyRecordModel.create(
              [
                {
                  orgId,
                  scope: 'correction:approve',
                  idempotencyKey: input.idempotencyKey,
                  requestHash,
                  responseBody: updated,
                },
              ],
              { session }
            );
            return;
          }

          if (reqDoc.status === CorrectionStatus.PENDING_SECOND_APPROVAL) {
            if (
              reqDoc.firstApprovedBy &&
              String(reqDoc.firstApprovedBy) === actorUid
            ) {
              throw new ForbiddenError(
                'High-value correction requires a second distinct Admin approver'
              );
            }
            reqDoc.secondApprovedBy = new Types.ObjectId(actorUid);
            reqDoc.secondApprovedAt = now;
            reqDoc.secondApprovalReason = input.reason;
          } else {
            reqDoc.firstApprovedBy = new Types.ObjectId(actorUid);
            reqDoc.firstApprovedAt = now;
            reqDoc.firstApprovalReason = input.reason;
          }

          reqDoc.status = CorrectionStatus.APPROVED;
          await reqDoc.save({ session });

          // Apply safe non-destructive metadata updates if present (never mutate payment/receipt amounts)
          const changes = reqDoc.requestedChanges;
          if (reqDoc.entityType === CorrectionEntityType.PAYMENT) {
            const setFields: Record<string, unknown> = {};
            if (typeof changes.notes === 'string') setFields.notes = changes.notes;
            if (typeof changes.transactionReference === 'string') {
              setFields.transactionReference = changes.transactionReference;
            }
            if (Object.keys(setFields).length > 0) {
              await PaymentModel.updateOne(
                { _id: reqDoc.entityId, orgId },
                { $set: setFields },
                { session }
              ).exec();
            }
          }

          await AuditLogService.record({
            orgId,
            actorUid,
            actorRole,
            action: 'CORRECTION_APPROVED',
            entityType: 'CorrectionRequest',
            entityId: String(reqDoc._id),
            reason: input.reason,
            correlationId,
            session,
            beforeSnapshot: { status: beforeStatus },
            afterSnapshot: {
              status: reqDoc.status,
              resolutionAction: reqDoc.resolutionAction,
            },
          });

          updated = reqDoc.toObject() as unknown as Record<string, unknown>;
          await IdempotencyRecordModel.create(
            [
              {
                orgId,
                scope: 'correction:approve',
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
          scope: 'correction:approve',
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
    requestId: string,
    input: ReviewCorrectionInput,
    actorUid: string,
    actorRole: string,
    correlationId?: string
  ) {
    if (!Types.ObjectId.isValid(requestId)) {
      throw new ValidationError('Invalid correction request ID');
    }

    const requestHash = computeRequestHash({
      operation: 'CORRECTION_REJECT',
      orgId: orgId.toString(),
      requestId,
      reason: input.reason,
    });

    const existing = await IdempotencyRecordModel.findOne({
      orgId,
      scope: 'correction:reject',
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
          const reqDoc = await CorrectionRequestModel.findOne({
            _id: new Types.ObjectId(requestId),
            orgId,
          })
            .session(session)
            .exec();

          if (!reqDoc) throw new NotFoundError('Correction request not found');
          if (
            reqDoc.status !== CorrectionStatus.PENDING &&
            reqDoc.status !== CorrectionStatus.PENDING_SECOND_APPROVAL
          ) {
            throw new ConflictError(
              `Correction request is already ${reqDoc.status}`
            );
          }

          const beforeStatus = reqDoc.status;
          reqDoc.status = CorrectionStatus.REJECTED;
          reqDoc.rejectedBy = new Types.ObjectId(actorUid);
          reqDoc.rejectedAt = new Date();
          reqDoc.rejectionReason = input.reason;
          await reqDoc.save({ session });

          await AuditLogService.record({
            orgId,
            actorUid,
            actorRole,
            action: 'CORRECTION_REJECTED',
            entityType: 'CorrectionRequest',
            entityId: String(reqDoc._id),
            reason: input.reason,
            correlationId,
            session,
            beforeSnapshot: { status: beforeStatus },
            afterSnapshot: { status: CorrectionStatus.REJECTED },
          });

          updated = reqDoc.toObject() as unknown as Record<string, unknown>;
          await IdempotencyRecordModel.create(
            [
              {
                orgId,
                scope: 'correction:reject',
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
          scope: 'correction:reject',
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
    query: ListCorrectionsQuery,
    actorUid: string,
    actorRole: string
  ) {
    const filter: Record<string, unknown> = { orgId };
    if (actorRole === OrgRole.MODERATOR) {
      filter.requestedBy = new Types.ObjectId(actorUid);
    }
    if (query.status) filter.status = query.status;
    if (query.entityType) filter.entityType = query.entityType;

    const skip = (query.page - 1) * query.limit;
    const [items, total] = await Promise.all([
      CorrectionRequestModel.find(filter)
        .populate('requestedBy', 'name email role')
        .populate('firstApprovedBy', 'name email')
        .populate('secondApprovedBy', 'name email')
        .populate('rejectedBy', 'name email')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(query.limit)
        .lean()
        .exec(),
      CorrectionRequestModel.countDocuments(filter).exec(),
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
