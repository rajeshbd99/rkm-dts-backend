import mongoose, { Types } from 'mongoose';
import { z } from 'zod';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../errors/AppError';
import { DonorModel } from '../models/Donor.model';
import {
  CreditEntryType,
  DonorCreditLedgerModel,
} from '../models/DonorCreditLedger.model';
import { MonthlyDueModel, MonthlyDueStatus } from '../models/MonthlyDue.model';
import {
  DonationType,
  PaymentModel,
  PaymentStatus,
} from '../models/Payment.model';
import { PaymentAllocationModel } from '../models/PaymentAllocation.model';
import { PaymentReversalModel } from '../models/PaymentReversal.model';
import { ReceiptModel, ReceiptStatus } from '../models/Receipt.model';
import { SettlementModel, SettlementStatus } from '../models/Settlement.model';
import { computeRequestHash } from '../utils/idempotency';
import {
  listReversalsQuerySchema,
  reversePaymentSchema,
} from '../validators/financialControl.validator';
import { AuditLogService } from './AuditLogService';
import { PeriodLockService } from './PeriodLockService';

type ReversePaymentInput = z.infer<typeof reversePaymentSchema>;
type ListReversalsQuery = z.infer<typeof listReversalsQuerySchema>;

export class ReversalService {
  static async reversePayment(
    orgId: Types.ObjectId,
    paymentId: string,
    input: ReversePaymentInput,
    actorUid: string,
    actorRole: string,
    correlationId?: string
  ) {
    if (!Types.ObjectId.isValid(paymentId)) {
      throw new ValidationError('Invalid paymentId');
    }

    const requestHash = computeRequestHash({
      operation: 'PAYMENT_REVERSAL',
      orgId: orgId.toString(),
      paymentId,
      reason: input.reason,
    });

    const existingByKey = await PaymentReversalModel.findOne({
      orgId,
      idempotencyKey: input.idempotencyKey,
    })
      .lean()
      .exec();

    if (existingByKey) {
      if (existingByKey.requestHash !== requestHash) {
        throw new ConflictError(
          'Idempotency key already used with a different reversal payload',
          'IDEMPOTENCY_CONFLICT'
        );
      }
      return { reversal: existingByKey, idempotentReplay: true };
    }

    const session = await mongoose.startSession();
    try {
      let result: { reversal: unknown; idempotentReplay: boolean } | null = null;

      await session.withTransaction(
        async () => {
          const payment = await PaymentModel.findOne({
            _id: new Types.ObjectId(paymentId),
            orgId,
          })
            .session(session)
            .exec();

          if (!payment) {
            throw new NotFoundError('Payment not found in this organization');
          }

          if (payment.status === PaymentStatus.REVERSED) {
            throw new ConflictError(
              'Payment has already been reversed',
              'ALREADY_REVERSED'
            );
          }

          await PeriodLockService.assertPeriodOpen(
            orgId,
            payment.transactionDate,
            session
          );

          if (payment.settlementId) {
            const linkedSettlement = await SettlementModel.findOne({
              _id: payment.settlementId,
              orgId,
            })
              .session(session)
              .lean()
              .exec();

            if (linkedSettlement?.status === SettlementStatus.APPROVED) {
              throw new ConflictError(
                'Cannot reverse a payment included in an APPROVED cash settlement',
                'SETTLEMENT_LOCKED'
              );
            }
            if (linkedSettlement?.status === SettlementStatus.PENDING) {
              throw new ConflictError(
                'Cannot reverse a payment while it is included in a PENDING settlement; reject the settlement first',
                'SETTLEMENT_PENDING'
              );
            }
          }

          // Reverse monthly allocations if this was a monthly payment
          if (payment.donationType === DonationType.MONTHLY) {
            const allocations = await PaymentAllocationModel.find({
              orgId,
              paymentId: payment._id,
            })
              .session(session)
              .lean()
              .exec();

            for (const alloc of allocations) {
              const due = await MonthlyDueModel.findOne({
                _id: alloc.monthlyDueId,
                orgId,
              })
                .session(session)
                .exec();

              if (!due) continue;

              due.paidAmountPaisa = Math.max(
                0,
                due.paidAmountPaisa - alloc.allocatedAmountPaisa
              );
              due.remainingBalancePaisa = Math.max(
                0,
                due.netAmountPaisa - due.paidAmountPaisa
              );

              if (due.remainingBalancePaisa === 0) {
                due.status =
                  due.paidAmountPaisa > 0
                    ? MonthlyDueStatus.PAID
                    : MonthlyDueStatus.WAIVED;
              } else if (due.paidAmountPaisa > 0) {
                due.status = MonthlyDueStatus.PARTIAL;
              } else {
                due.status = MonthlyDueStatus.UNPAID;
              }

              await due.save({ session });
            }

            // Reconcile donor credit:
            // 1) If payment spent existing donor credit, restore it.
            if (payment.donorId && payment.creditAppliedPaisa > 0) {
              const restoredDonor = await DonorModel.findOneAndUpdate(
                { _id: payment.donorId, orgId },
                { $inc: { creditBalancePaisa: payment.creditAppliedPaisa } },
                { session, new: true }
              ).exec();

              if (restoredDonor) {
                await DonorCreditLedgerModel.create(
                  [
                    {
                      orgId,
                      donorId: payment.donorId,
                      entryType: CreditEntryType.CREDIT_REVERSED,
                      amountPaisa: payment.creditAppliedPaisa,
                      signedAmountPaisa: payment.creditAppliedPaisa,
                      balanceAfterPaisa: restoredDonor.creditBalancePaisa,
                      paymentId: payment._id,
                      reason: `Credit restored from reversed payment: ${input.reason}`,
                      idempotencyKey: `${input.idempotencyKey}:restore`,
                      createdBy: new Types.ObjectId(actorUid),
                    },
                  ],
                  { session }
                );
              }
            }

            // 2) If payment generated excess credit, deduct it (guarding against negative balance).
            if (payment.donorId && payment.excessCreditPaisa > 0) {
              const deductedDonor = await DonorModel.findOneAndUpdate(
                {
                  _id: payment.donorId,
                  orgId,
                  creditBalancePaisa: { $gte: payment.excessCreditPaisa },
                },
                { $inc: { creditBalancePaisa: -payment.excessCreditPaisa } },
                { session, new: true }
              ).exec();

              if (!deductedDonor) {
                throw new ConflictError(
                  'Cannot reverse payment: excess donor credit generated by this payment has already been spent'
                );
              }

              await DonorCreditLedgerModel.create(
                [
                  {
                    orgId,
                    donorId: payment.donorId,
                    entryType: CreditEntryType.CREDIT_REVERSED,
                    amountPaisa: payment.excessCreditPaisa,
                    signedAmountPaisa: -payment.excessCreditPaisa,
                    balanceAfterPaisa: deductedDonor.creditBalancePaisa,
                    paymentId: payment._id,
                    reason: `Excess credit reversed: ${input.reason}`,
                    idempotencyKey: `${input.idempotencyKey}:deduct`,
                    createdBy: new Types.ObjectId(actorUid),
                  },
                ],
                { session }
              );
            }
          }

          const now = new Date();
          const [reversalDoc] = await PaymentReversalModel.create(
            [
              {
                orgId,
                paymentId: payment._id,
                receiptId: payment.receiptId ?? null,
                donorId: payment.donorId ?? null,
                donationType: payment.donationType,
                reversedAmountPaisa: payment.amountPaisa,
                reversedCreditAppliedPaisa: payment.creditAppliedPaisa ?? 0,
                reversedExcessCreditPaisa: payment.excessCreditPaisa ?? 0,
                reason: input.reason,
                idempotencyKey: input.idempotencyKey,
                requestHash,
                reversedBy: new Types.ObjectId(actorUid),
                reversedAt: now,
              },
            ],
            { session }
          );

          payment.status = PaymentStatus.REVERSED;
          await payment.save({ session });

          if (payment.receiptId) {
            await ReceiptModel.updateOne(
              { _id: payment.receiptId, orgId },
              { $set: { status: ReceiptStatus.REVERSED } },
              { session }
            ).exec();
          }

          await AuditLogService.record({
            orgId,
            actorUid,
            actorRole,
            action: 'PAYMENT_REVERSED',
            entityType: 'Payment',
            entityId: String(payment._id),
            reason: input.reason,
            correlationId,
            session,
            beforeSnapshot: { status: PaymentStatus.FINALIZED },
            afterSnapshot: {
              status: PaymentStatus.REVERSED,
              reversalId: String(reversalDoc._id),
            },
          });

          result = {
            reversal: reversalDoc.toObject(),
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
        const racedByKey = await PaymentReversalModel.findOne({
          orgId,
          idempotencyKey: input.idempotencyKey,
        })
          .lean()
          .exec();
        if (racedByKey) {
          if (racedByKey.requestHash !== requestHash) {
            throw new ConflictError(
              'Idempotency key already used with a different reversal payload',
              'IDEMPOTENCY_CONFLICT'
            );
          }
          return { reversal: racedByKey, idempotentReplay: true };
        }
        throw new ConflictError(
          'Payment has already been reversed',
          'ALREADY_REVERSED'
        );
      }
      throw err;
    } finally {
      await session.endSession();
    }
  }

  static async list(orgId: Types.ObjectId, query: ListReversalsQuery) {
    const filter = { orgId };
    const skip = (query.page - 1) * query.limit;
    const [items, total] = await Promise.all([
      PaymentReversalModel.find(filter)
        .populate('donorId', 'donorCode name')
        .populate('reversedBy', 'name email')
        .sort({ reversedAt: -1 })
        .skip(skip)
        .limit(query.limit)
        .lean()
        .exec(),
      PaymentReversalModel.countDocuments(filter).exec(),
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
