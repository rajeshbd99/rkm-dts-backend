import crypto from 'crypto';
import mongoose, { ClientSession, Types } from 'mongoose';
import { z } from 'zod';
import {
  ConflictError,
  NotFoundError,
  PeriodLockedError,
  ValidationError,
} from '../errors/AppError';
import { nextOrgSequence } from '../models/Counter.model';
import { DonorModel, DonorStatus } from '../models/Donor.model';
import {
  CreditEntryType,
  DonorCreditLedgerModel,
} from '../models/DonorCreditLedger.model';
import { MonthlyDueModel, MonthlyDueStatus } from '../models/MonthlyDue.model';
import { OrganizationModel } from '../models/Organization.model';
import {
  DonationType,
  PaymentMethod,
  PaymentModel,
  PaymentStatus,
} from '../models/Payment.model';
import {
  AllocationSourceType,
  PaymentAllocationModel,
} from '../models/PaymentAllocation.model';
import { PeriodLockModel, PeriodLockStatus } from '../models/PeriodLock.model';
import { ReceiptModel, ReceiptStatus } from '../models/Receipt.model';
import {
  SubscriptionModel,
  SubscriptionStatus,
} from '../models/Subscription.model';
import { UserModel } from '../models/User.model';
import {
  compareMonthKey,
  computeDueTimestamps,
  getNextMonthKey,
  toDhakaParts,
} from '../utils/bdCalendar';
import {
  paisaToBengaliWords,
  paisaToEnglishWords,
} from '../utils/bengaliWords';
import {
  assertPositivePaisa,
  bdtToPaisa,
  paisaToBdtString,
} from '../utils/money';
import {
  applyDonorCreditSchema,
  createMonthlyPaymentSchema,
  listMonthlyPaymentsQuerySchema,
  previewMonthlyPaymentSchema,
} from '../validators/monthly.validator';
import { AssignmentService } from './AssignmentService';
import { AuditLogService } from './AuditLogService';
import { resolveEffectiveAmountPaisa } from './DueGenerationService';
import { PeriodLockService } from './PeriodLockService';

type PreviewInput = z.infer<typeof previewMonthlyPaymentSchema>;
type CreateMonthlyPaymentInput = z.infer<typeof createMonthlyPaymentSchema>;
type ApplyCreditInput = z.infer<typeof applyDonorCreditSchema>;
type ListMonthlyPaymentsQuery = z.infer<typeof listMonthlyPaymentsQuerySchema>;

export class MonthlyPaymentService {
  private static async generateAdvanceDuesInSession(
    orgId: Types.ObjectId,
    donorId: Types.ObjectId,
    subscriptionId: string | undefined,
    advanceMonthsCount: number,
    donorSnapshot: { donorCode: string; name: string; phone?: string | null },
    session: ClientSession
  ) {
    if (advanceMonthsCount <= 0) return;

    const subFilter: Record<string, unknown> = {
      orgId,
      donorId,
      status: SubscriptionStatus.ACTIVE,
    };
    if (subscriptionId) {
      if (!Types.ObjectId.isValid(subscriptionId)) {
        throw new ValidationError('Invalid subscriptionId');
      }
      subFilter._id = new Types.ObjectId(subscriptionId);
    }

    const subs = await SubscriptionModel.find(subFilter).session(session).exec();
    if (subs.length === 0) {
      throw new NotFoundError('No active subscription found for advance payment');
    }
    if (!subscriptionId && subs.length > 1) {
      throw new ValidationError(
        'subscriptionId is required when donor has multiple active subscriptions'
      );
    }

    const sub = subs[0];
    const latestDue = await MonthlyDueModel.findOne({
      orgId,
      subscriptionId: sub._id,
    })
      .sort({ monthKey: -1 })
      .session(session)
      .lean()
      .exec();

    let cursor = latestDue
      ? getNextMonthKey(latestDue.monthKey)
      : compareMonthKey(sub.nextEligibleMonthKey, sub.firstEligibleMonthKey) >= 0
        ? sub.nextEligibleMonthKey
        : sub.firstEligibleMonthKey;

    const now = new Date();
    for (let i = 0; i < advanceMonthsCount; i += 1) {
      const amountPaisa = await resolveEffectiveAmountPaisa(
        orgId,
        sub._id,
        cursor,
        sub.monthlyAmountPaisa
      );
      const { dueDate, overdueStartsAt } = computeDueTimestamps(cursor, 5);

      await MonthlyDueModel.create(
        [
          {
            orgId,
            subscriptionId: sub._id,
            donorId,
            monthKey: cursor,
            dueDate,
            overdueStartsAt,
            originalAmountPaisa: amountPaisa,
            waivedAmountPaisa: 0,
            netAmountPaisa: amountPaisa,
            paidAmountPaisa: 0,
            remainingBalancePaisa: amountPaisa,
            status: MonthlyDueStatus.UNPAID,
            donorSnapshot,
            subscriptionSnapshot: {
              subscriptionCode: sub.subscriptionCode,
              collectorId: sub.collectorId ?? null,
            },
            generatedAt: now,
          },
        ],
        { session }
      );
      cursor = getNextMonthKey(cursor);
    }

    if (compareMonthKey(cursor, sub.nextEligibleMonthKey) > 0) {
      sub.nextEligibleMonthKey = cursor;
      await sub.save({ session });
    }
  }

  static async previewAllocation(orgId: Types.ObjectId, input: PreviewInput) {
    if (!Types.ObjectId.isValid(input.donorId)) {
      throw new ValidationError('Invalid donorId');
    }

    const amountPaisa = bdtToPaisa(input.amountBdt);
    assertPositivePaisa(amountPaisa, 'Payment amount');

    const [org, donor] = await Promise.all([
      OrganizationModel.findById(orgId).lean().exec(),
      DonorModel.findOne({
        _id: new Types.ObjectId(input.donorId),
        orgId,
        status: DonorStatus.ACTIVE,
      })
        .lean()
        .exec(),
    ]);

    if (!org) throw new NotFoundError('Organization not found');
    if (!donor) throw new NotFoundError('Active donor not found');

    const dueFilter: Record<string, unknown> = {
      orgId,
      donorId: donor._id,
      remainingBalancePaisa: { $gt: 0 },
    };
    if (input.subscriptionId) {
      if (!Types.ObjectId.isValid(input.subscriptionId)) {
        throw new ValidationError('Invalid subscriptionId');
      }
      dueFilter.subscriptionId = new Types.ObjectId(input.subscriptionId);
    }

    const existingDues = await MonthlyDueModel.find(dueFilter)
      .sort({ monthKey: 1, createdAt: 1 })
      .lean()
      .exec();

    const simulatedDues = existingDues.map((d) => ({
      monthlyDueId: String(d._id),
      monthKey: d.monthKey,
      remainingBalancePaisa: d.remainingBalancePaisa,
      isAdvance: false,
    }));

    if (input.advanceMonthsCount > 0) {
      const subFilter: Record<string, unknown> = {
        orgId,
        donorId: donor._id,
        status: SubscriptionStatus.ACTIVE,
      };
      if (input.subscriptionId) {
        subFilter._id = new Types.ObjectId(input.subscriptionId);
      }
      const subs = await SubscriptionModel.find(subFilter).lean().exec();
      if (subs.length === 1) {
        const sub = subs[0];
        const latestDue = await MonthlyDueModel.findOne({
          orgId,
          subscriptionId: sub._id,
        })
          .sort({ monthKey: -1 })
          .lean()
          .exec();

        let cursor = latestDue
          ? getNextMonthKey(latestDue.monthKey)
          : sub.nextEligibleMonthKey;

        for (let i = 0; i < input.advanceMonthsCount; i += 1) {
          const amt = await resolveEffectiveAmountPaisa(
            orgId,
            sub._id,
            cursor,
            sub.monthlyAmountPaisa
          );
          simulatedDues.push({
            monthlyDueId: `ADVANCE:${cursor}`,
            monthKey: cursor,
            remainingBalancePaisa: amt,
            isAdvance: true,
          });
          cursor = getNextMonthKey(cursor);
        }
      }
    }

    let remainingPayment = amountPaisa;
    const allocations: Array<{
      monthlyDueId: string;
      monthKey: string;
      allocatedFromPaymentPaisa: number;
      allocatedFromCreditPaisa: number;
      remainingAfterPaisa: number;
      isAdvance: boolean;
    }> = [];

    for (const due of simulatedDues) {
      if (remainingPayment <= 0) break;
      const alloc = Math.min(remainingPayment, due.remainingBalancePaisa);
      due.remainingBalancePaisa -= alloc;
      remainingPayment -= alloc;
      allocations.push({
        monthlyDueId: due.monthlyDueId,
        monthKey: due.monthKey,
        allocatedFromPaymentPaisa: alloc,
        allocatedFromCreditPaisa: 0,
        remainingAfterPaisa: due.remainingBalancePaisa,
        isAdvance: due.isAdvance,
      });
    }

    const shouldApplyCredit =
      input.applyCredit ?? org.featureFlags?.autoApplyDonorCredit ?? true;
    let creditUsedPaisa = 0;
    if (shouldApplyCredit && donor.creditBalancePaisa > 0) {
      let availCredit = donor.creditBalancePaisa;
      for (const due of simulatedDues) {
        if (availCredit <= 0) break;
        if (due.remainingBalancePaisa <= 0) continue;
        const creditAlloc = Math.min(availCredit, due.remainingBalancePaisa);
        due.remainingBalancePaisa -= creditAlloc;
        availCredit -= creditAlloc;
        creditUsedPaisa += creditAlloc;

        const existingEntry = allocations.find(
          (a) => a.monthlyDueId === due.monthlyDueId
        );
        if (existingEntry) {
          existingEntry.allocatedFromCreditPaisa += creditAlloc;
          existingEntry.remainingAfterPaisa = due.remainingBalancePaisa;
        } else {
          allocations.push({
            monthlyDueId: due.monthlyDueId,
            monthKey: due.monthKey,
            allocatedFromPaymentPaisa: 0,
            allocatedFromCreditPaisa: creditAlloc,
            remainingAfterPaisa: due.remainingBalancePaisa,
            isAdvance: due.isAdvance,
          });
        }
      }
    }

    return {
      amountPaisa,
      availableCreditPaisa: donor.creditBalancePaisa,
      creditUsedPaisa,
      excessCreditAddedPaisa: remainingPayment,
      allocations,
    };
  }

  static async recordPayment(
    orgId: Types.ObjectId,
    input: CreateMonthlyPaymentInput,
    actorUid: string,
    actorName: string,
    actorRole: string,
    correlationId?: string,
    simulatePostAllocationFailure = false
  ) {
    if (!Types.ObjectId.isValid(input.donorId)) {
      throw new ValidationError('Invalid donorId');
    }

    let amountPaisa: number;
    try {
      amountPaisa = bdtToPaisa(input.amountBdt);
      assertPositivePaisa(amountPaisa, 'Monthly payment amount');
    } catch (err) {
      throw new ValidationError(
        err instanceof Error ? err.message : 'Invalid payment amount'
      );
    }

    const org = await OrganizationModel.findById(orgId).lean().exec();
    if (!org) throw new NotFoundError('Organization not found');

    const shouldApplyCredit =
      input.applyCredit ?? org.featureFlags?.autoApplyDonorCredit ?? true;

    const requestHash = crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          operation: 'MONTHLY_PAYMENT',
          orgId: orgId.toString(),
          donorId: input.donorId,
          subscriptionId: input.subscriptionId ?? null,
          amountPaisa,
          paymentMethod: input.paymentMethod,
          transactionReference: input.transactionReference ?? null,
          applyCredit: shouldApplyCredit,
          advanceMonthsCount: input.advanceMonthsCount,
        })
      )
      .digest('hex');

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
          'Idempotency key already used with a different payment payload',
          'IDEMPOTENCY_CONFLICT'
        );
      }
      const existingReceipt = await ReceiptModel.findOne({
        orgId,
        paymentId: existingPayment._id,
      })
        .lean()
        .exec();
      const allocations = await PaymentAllocationModel.find({
        orgId,
        paymentId: existingPayment._id,
      })
        .lean()
        .exec();

      return {
        payment: existingPayment,
        receipt: existingReceipt,
        allocations,
        idempotentReplay: true,
      };
    }

    const transactionDate = input.transactionDate ?? new Date();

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
        'Cannot record monthly payment in a closed financial period'
      );
    }

    let collectorId = new Types.ObjectId(actorUid);
    let collectorName = actorName;
    if (input.collectorId) {
      if (!Types.ObjectId.isValid(input.collectorId)) {
        throw new ValidationError('Invalid collectorId');
      }
      const collectorUser = await UserModel.findById(input.collectorId)
        .lean()
        .exec();
      if (!collectorUser) throw new NotFoundError('Collector user not found');
      collectorId = collectorUser._id;
      collectorName = collectorUser.name;
    }

    const session = await mongoose.startSession();
    try {
      let result: {
        payment: { _id: unknown };
        receipt: { receiptNumber: string };
        allocations: unknown[];
        idempotentReplay: boolean;
      } | null = null;

      await session.withTransaction(
        async () => {
          await PeriodLockService.assertPeriodOpen(
            orgId,
            transactionDate,
            session
          );
          const donor = await DonorModel.findOne({
            _id: new Types.ObjectId(input.donorId),
            orgId,
            status: DonorStatus.ACTIVE,
          })
            .session(session)
            .exec();

          if (!donor) {
            throw new NotFoundError(
              'Active donor not found in this organization'
            );
          }

          await AssignmentService.assertModeratorDonorAccess(
            orgId,
            actorUid,
            actorRole,
            donor
          );

          if (input.advanceMonthsCount > 0) {
            await this.generateAdvanceDuesInSession(
              orgId,
              donor._id,
              input.subscriptionId,
              input.advanceMonthsCount,
              {
                donorCode: donor.donorCode,
                name: donor.name,
                phone: donor.phone ?? null,
              },
              session
            );
          }

          const dueFilter: Record<string, unknown> = {
            orgId,
            donorId: donor._id,
            remainingBalancePaisa: { $gt: 0 },
          };
          if (input.subscriptionId) {
            if (!Types.ObjectId.isValid(input.subscriptionId)) {
              throw new ValidationError('Invalid subscriptionId');
            }
            dueFilter.subscriptionId = new Types.ObjectId(input.subscriptionId);
          }

          // Oldest Outstanding Month First
          const unpaidDues = await MonthlyDueModel.find(dueFilter)
            .sort({ monthKey: 1, createdAt: 1 })
            .session(session)
            .exec();

          const paymentId = new Types.ObjectId();
          const now = new Date();
          const createdAllocations: unknown[] = [];
          const monthsCoveredSet = new Set<string>();

          let remainingPayment = amountPaisa;
          for (const due of unpaidDues) {
            if (remainingPayment <= 0) break;
            const beforeBal = due.remainingBalancePaisa;
            const allocAmount = Math.min(remainingPayment, beforeBal);
            if (allocAmount <= 0) continue;

            const afterBal = beforeBal - allocAmount;
            if (afterBal < 0) {
              throw new Error('Invariant violation: negative remaining balance');
            }

            due.paidAmountPaisa += allocAmount;
            due.remainingBalancePaisa = afterBal;
            due.status =
              afterBal === 0
                ? MonthlyDueStatus.PAID
                : MonthlyDueStatus.PARTIAL;
            await due.save({ session });

            const [allocDoc] = await PaymentAllocationModel.create(
              [
                {
                  orgId,
                  paymentId,
                  donorId: donor._id,
                  subscriptionId: due.subscriptionId,
                  monthlyDueId: due._id,
                  monthKey: due.monthKey,
                  allocatedAmountPaisa: allocAmount,
                  sourceType: AllocationSourceType.PAYMENT,
                  dueRemainingBeforePaisa: beforeBal,
                  dueRemainingAfterPaisa: afterBal,
                  allocatedAt: now,
                  createdBy: new Types.ObjectId(actorUid),
                },
              ],
              { session }
            );
            createdAllocations.push(allocDoc.toObject());
            monthsCoveredSet.add(due.monthKey);
            remainingPayment -= allocAmount;
          }

          // Apply available donor credit if enabled and any unpaid balance remains
          let creditAppliedPaisa = 0;
          if (shouldApplyCredit && donor.creditBalancePaisa > 0) {
            const totalRemainingAfterCash = unpaidDues.reduce(
              (sum, d) => sum + d.remainingBalancePaisa,
              0
            );
            const creditToSpend = Math.min(
              donor.creditBalancePaisa,
              totalRemainingAfterCash
            );

            if (creditToSpend > 0) {
              const updatedDonor = await DonorModel.findOneAndUpdate(
                {
                  _id: donor._id,
                  orgId,
                  creditBalancePaisa: { $gte: creditToSpend },
                },
                { $inc: { creditBalancePaisa: -creditToSpend } },
                { session, new: true }
              ).exec();

              if (!updatedDonor) {
                throw new ConflictError(
                  'Concurrent credit spending conflict detected'
                );
              }

              let creditCursor = creditToSpend;
              let runningBalance = updatedDonor.creditBalancePaisa + creditToSpend;

              for (const due of unpaidDues) {
                if (creditCursor <= 0) break;
                if (due.remainingBalancePaisa <= 0) continue;

                const beforeBal = due.remainingBalancePaisa;
                const allocCredit = Math.min(creditCursor, beforeBal);
                const afterBal = beforeBal - allocCredit;

                due.paidAmountPaisa += allocCredit;
                due.remainingBalancePaisa = afterBal;
                due.status =
                  afterBal === 0
                    ? MonthlyDueStatus.PAID
                    : MonthlyDueStatus.PARTIAL;
                await due.save({ session });

                runningBalance -= allocCredit;

                const [allocDoc] = await PaymentAllocationModel.create(
                  [
                    {
                      orgId,
                      paymentId,
                      donorId: donor._id,
                      subscriptionId: due.subscriptionId,
                      monthlyDueId: due._id,
                      monthKey: due.monthKey,
                      allocatedAmountPaisa: allocCredit,
                      sourceType: AllocationSourceType.CREDIT,
                      dueRemainingBeforePaisa: beforeBal,
                      dueRemainingAfterPaisa: afterBal,
                      allocatedAt: now,
                      createdBy: new Types.ObjectId(actorUid),
                    },
                  ],
                  { session }
                );
                createdAllocations.push(allocDoc.toObject());
                monthsCoveredSet.add(due.monthKey);

                await DonorCreditLedgerModel.create(
                  [
                    {
                      orgId,
                      donorId: donor._id,
                      entryType: CreditEntryType.CREDIT_APPLIED,
                      amountPaisa: allocCredit,
                      signedAmountPaisa: -allocCredit,
                      balanceAfterPaisa: runningBalance,
                      paymentId,
                      monthlyDueId: due._id,
                      monthKey: due.monthKey,
                      reason: `Applied to monthly due ${due.monthKey}`,
                      idempotencyKey: input.idempotencyKey,
                      createdBy: new Types.ObjectId(actorUid),
                    },
                  ],
                  { session }
                );

                creditCursor -= allocCredit;
                creditAppliedPaisa += allocCredit;
              }
            }
          }

          // Excess payment -> immutable donor credit ledger
          const excessCreditPaisa = remainingPayment;
          if (excessCreditPaisa > 0) {
            const updatedDonor = await DonorModel.findOneAndUpdate(
              { _id: donor._id, orgId },
              {
                $inc: { creditBalancePaisa: excessCreditPaisa },
                $set: { hasFinancialHistory: true },
              },
              { session, new: true }
            ).exec();

            if (!updatedDonor) {
              throw new NotFoundError('Donor not found during credit update');
            }

            await DonorCreditLedgerModel.create(
              [
                {
                  orgId,
                  donorId: donor._id,
                  entryType: CreditEntryType.CREDIT_ADDED,
                  amountPaisa: excessCreditPaisa,
                  signedAmountPaisa: excessCreditPaisa,
                  balanceAfterPaisa: updatedDonor.creditBalancePaisa,
                  paymentId,
                  reason: 'Excess monthly payment credited to donor ledger',
                  idempotencyKey: input.idempotencyKey,
                  createdBy: new Types.ObjectId(actorUid),
                },
              ],
              { session }
            );
          } else {
            await DonorModel.updateOne(
              { _id: donor._id, orgId },
              { $set: { hasFinancialHistory: true } },
              { session }
            ).exec();
          }

          const isCash = input.paymentMethod === PaymentMethod.CASH;
          const series = org.receiptSettings?.monthlySeries ?? 'MD';
          const dhakaYear = toDhakaParts(transactionDate).year;
          const seqKey =
            org.receiptSettings?.resetPolicy === 'CONTINUOUS'
              ? `RCP_${series}_ALL`
              : `RCP_${series}_${dhakaYear}`;
          const seq = await nextOrgSequence(orgId, seqKey, session);
          const receiptNumber = `${org.organizationCode}-${series}-${dhakaYear}-${String(seq).padStart(5, '0')}`;

          const monthsCovered = Array.from(monthsCoveredSet).sort();

          const [receiptDoc] = await ReceiptModel.create(
            [
              {
                orgId,
                receiptNumber,
                receiptSeries: series,
                year: dhakaYear,
                sequenceNumber: seq,
                paymentId,
                receiptType: 'MONTHLY',
                donorSnapshot: {
                  donorId: String(donor._id),
                  donorCode: donor.donorCode,
                  name: donor.name,
                  phone: donor.phone ?? null,
                  address: donor.address ?? null,
                  isAnonymous: false,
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
                  headNameBn: 'মাসিক চাঁদা',
                  headNameEn: 'Monthly Subscription',
                  monthsCovered,
                  creditAppliedPaisa,
                  excessCreditPaisa,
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

          const [paymentDoc] = await PaymentModel.create(
            [
              {
                _id: paymentId,
                orgId,
                donorId: donor._id,
                isAnonymous: false,
                donationType: DonationType.MONTHLY,
                transactionDate,
                amountPaisa,
                creditAppliedPaisa,
                excessCreditPaisa,
                paymentMethod: input.paymentMethod,
                isCash,
                transactionReference: input.transactionReference,
                collectorId,
                status: PaymentStatus.FINALIZED,
                receiptId: receiptDoc._id,
                idempotencyKey: input.idempotencyKey,
                requestHash,
                notes: input.notes,
                createdBy: new Types.ObjectId(actorUid),
                finalizedAt: now,
              },
            ],
            { session }
          );

          await AuditLogService.record({
            orgId,
            actorUid,
            actorRole,
            action: 'MONTHLY_PAYMENT_FINALIZED',
            entityType: 'Payment',
            entityId: String(paymentDoc._id),
            afterSnapshot: {
              amountPaisa,
              paymentMethod: input.paymentMethod,
              receiptNumber: receiptDoc.receiptNumber,
            },
            correlationId,
            session,
          });

          if (simulatePostAllocationFailure) {
            throw new Error('SIMULATED_MONTHLY_PAYMENT_ROLLBACK');
          }

          result = {
            payment: paymentDoc.toObject() as unknown as { _id: unknown },
            receipt: receiptDoc.toObject() as unknown as { receiptNumber: string },
            allocations: createdAllocations,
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
        const racedPayment = await PaymentModel.findOne({
          orgId,
          idempotencyKey: input.idempotencyKey,
        })
          .lean()
          .exec();
        if (racedPayment) {
          if (racedPayment.requestHash && racedPayment.requestHash !== requestHash) {
            throw new ConflictError(
              'Idempotency key already used with a different payment payload',
              'IDEMPOTENCY_CONFLICT'
            );
          }
          const racedReceipt = await ReceiptModel.findOne({
            orgId,
            paymentId: racedPayment._id,
          })
            .lean()
            .exec();
          const racedAllocations = await PaymentAllocationModel.find({
            orgId,
            paymentId: racedPayment._id,
          })
            .lean()
            .exec();
          return {
            payment: racedPayment,
            receipt: racedReceipt,
            allocations: racedAllocations,
            idempotentReplay: true,
          };
        }
      }
      throw err;
    } finally {
      await session.endSession();
    }
  }

  static async applyDonorCredit(
    orgId: Types.ObjectId,
    input: ApplyCreditInput,
    actorUid: string,
    actorRole: string,
    correlationId?: string
  ) {
    if (!Types.ObjectId.isValid(input.donorId)) {
      throw new ValidationError('Invalid donorId');
    }

    const existingLedger = await DonorCreditLedgerModel.findOne({
      orgId,
      idempotencyKey: input.idempotencyKey,
      entryType: CreditEntryType.CREDIT_APPLIED,
    })
      .lean()
      .exec();

    if (existingLedger) {
      return {
        appliedPaisa: 0,
        idempotentReplay: true,
      };
    }

    const maxCreditPaisa =
      input.maxCreditBdt !== undefined
        ? bdtToPaisa(input.maxCreditBdt)
        : undefined;
    if (maxCreditPaisa !== undefined) {
      assertPositivePaisa(maxCreditPaisa, 'Credit amount');
    }

    const session = await mongoose.startSession();
    try {
      let appliedPaisa = 0;
      let remainingCreditBalancePaisa = 0;
      const allocations: unknown[] = [];

      await session.withTransaction(
        async () => {
          await PeriodLockService.assertPeriodOpen(
            orgId,
            new Date(),
            session
          );
          const donor = await DonorModel.findOne({
            _id: new Types.ObjectId(input.donorId),
            orgId,
            status: DonorStatus.ACTIVE,
          })
            .session(session)
            .exec();

          if (!donor) throw new NotFoundError('Active donor not found');
          if (donor.creditBalancePaisa <= 0) {
            throw new ConflictError('Donor has no available credit balance');
          }

          const dueFilter: Record<string, unknown> = {
            orgId,
            donorId: donor._id,
            remainingBalancePaisa: { $gt: 0 },
          };
          if (input.subscriptionId) {
            if (!Types.ObjectId.isValid(input.subscriptionId)) {
              throw new ValidationError('Invalid subscriptionId');
            }
            dueFilter.subscriptionId = new Types.ObjectId(input.subscriptionId);
          }

          const unpaidDues = await MonthlyDueModel.find(dueFilter)
            .sort({ monthKey: 1, createdAt: 1 })
            .session(session)
            .exec();

          const totalDue = unpaidDues.reduce(
            (sum, d) => sum + d.remainingBalancePaisa,
            0
          );
          if (totalDue <= 0) {
            throw new ConflictError('No unpaid monthly dues to apply credit to');
          }

          const cap = maxCreditPaisa
            ? Math.min(maxCreditPaisa, donor.creditBalancePaisa)
            : donor.creditBalancePaisa;
          const creditToSpend = Math.min(cap, totalDue);

          const updatedDonor = await DonorModel.findOneAndUpdate(
            {
              _id: donor._id,
              orgId,
              creditBalancePaisa: { $gte: creditToSpend },
            },
            { $inc: { creditBalancePaisa: -creditToSpend } },
            { session, new: true }
          ).exec();

          if (!updatedDonor) {
            throw new ConflictError(
              'Concurrent credit spending conflict detected'
            );
          }

          remainingCreditBalancePaisa = updatedDonor.creditBalancePaisa;
          let runningBalance = updatedDonor.creditBalancePaisa + creditToSpend;
          let cursor = creditToSpend;
          const now = new Date();

          for (const due of unpaidDues) {
            if (cursor <= 0) break;
            const beforeBal = due.remainingBalancePaisa;
            const alloc = Math.min(cursor, beforeBal);
            const afterBal = beforeBal - alloc;

            due.paidAmountPaisa += alloc;
            due.remainingBalancePaisa = afterBal;
            due.status =
              afterBal === 0
                ? MonthlyDueStatus.PAID
                : MonthlyDueStatus.PARTIAL;
            await due.save({ session });

            runningBalance -= alloc;

            const [allocDoc] = await PaymentAllocationModel.create(
              [
                {
                  orgId,
                  donorId: donor._id,
                  subscriptionId: due.subscriptionId,
                  monthlyDueId: due._id,
                  monthKey: due.monthKey,
                  allocatedAmountPaisa: alloc,
                  sourceType: AllocationSourceType.CREDIT,
                  dueRemainingBeforePaisa: beforeBal,
                  dueRemainingAfterPaisa: afterBal,
                  allocatedAt: now,
                  createdBy: new Types.ObjectId(actorUid),
                },
              ],
              { session }
            );
            allocations.push(allocDoc.toObject());

            await DonorCreditLedgerModel.create(
              [
                {
                  orgId,
                  donorId: donor._id,
                  entryType: CreditEntryType.CREDIT_APPLIED,
                  amountPaisa: alloc,
                  signedAmountPaisa: -alloc,
                  balanceAfterPaisa: runningBalance,
                  monthlyDueId: due._id,
                  monthKey: due.monthKey,
                  reason: `Manual credit application to ${due.monthKey}`,
                  idempotencyKey: input.idempotencyKey,
                  createdBy: new Types.ObjectId(actorUid),
                },
              ],
              { session }
            );

            cursor -= alloc;
            appliedPaisa += alloc;
          }

          await AuditLogService.record({
            orgId,
            actorUid,
            actorRole,
            action: 'DONOR_CREDIT_APPLIED',
            entityType: 'Donor',
            entityId: input.donorId,
            afterSnapshot: { appliedPaisa, remainingCreditBalancePaisa },
            correlationId,
            session,
          });
        },
        {
          readConcern: { level: 'snapshot' },
          writeConcern: { w: 'majority' },
        }
      );

      return {
        appliedPaisa,
        remainingCreditBalancePaisa,
        allocations,
        idempotentReplay: false,
      };
    } finally {
      await session.endSession();
    }
  }

  static async getDonorCreditSummary(orgId: Types.ObjectId, donorId: string) {
    if (!Types.ObjectId.isValid(donorId)) {
      throw new ValidationError('Invalid donorId');
    }

    const donor = await DonorModel.findOne({
      _id: new Types.ObjectId(donorId),
      orgId,
    })
      .select('donorCode name creditBalancePaisa')
      .lean()
      .exec();

    if (!donor) throw new NotFoundError('Donor not found');

    const ledger = await DonorCreditLedgerModel.find({
      orgId,
      donorId: donor._id,
    })
      .sort({ createdAt: -1 })
      .lean()
      .exec();

    const ledgerDerivedBalancePaisa = ledger.reduce(
      (sum, entry) => sum + entry.signedAmountPaisa,
      0
    );

    return {
      donor,
      creditBalancePaisa: donor.creditBalancePaisa,
      ledgerDerivedBalancePaisa,
      isReconciled: donor.creditBalancePaisa === ledgerDerivedBalancePaisa,
      ledger,
    };
  }

  static async reconcileDonorCreditBalance(
    orgId: Types.ObjectId,
    donorId: string
  ) {
    const summary = await this.getDonorCreditSummary(orgId, donorId);
    return {
      donorId,
      cachedBalancePaisa: summary.creditBalancePaisa,
      ledgerDerivedBalancePaisa: summary.ledgerDerivedBalancePaisa,
      discrepancyPaisa:
        summary.creditBalancePaisa - summary.ledgerDerivedBalancePaisa,
      isReconciled: summary.isReconciled,
    };
  }

  static async listMonthlyPayments(
    orgId: Types.ObjectId,
    query: ListMonthlyPaymentsQuery,
    actorUid?: string,
    actorRole?: string
  ) {
    const filter: Record<string, unknown> = {
      orgId,
      donationType: DonationType.MONTHLY,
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
    if (query.donorId) {
      if (!Types.ObjectId.isValid(query.donorId)) {
        throw new ValidationError('Invalid donorId');
      }
      filter.donorId = new Types.ObjectId(query.donorId);
    }

    const skip = (query.page - 1) * query.limit;
    const [items, total] = await Promise.all([
      PaymentModel.find(filter)
        .populate('donorId', 'donorCode name phone')
        .populate('receiptId')
        .sort({ transactionDate: -1, createdAt: -1 })
        .skip(skip)
        .limit(query.limit)
        .lean()
        .exec(),
      PaymentModel.countDocuments(filter).exec(),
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
