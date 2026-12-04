import { Types } from 'mongoose';
import { OrgRole, OrgStatus } from '../constants/roles';
import { CorrectionRequestModel, CorrectionStatus } from '../models/CorrectionRequest.model';
import { DonorModel, DonorStatus } from '../models/Donor.model';
import { MonthlyDueModel } from '../models/MonthlyDue.model';
import { OrganizationModel } from '../models/Organization.model';
import {
  DonationType,
  PaymentModel,
  PaymentStatus,
} from '../models/Payment.model';
import { PaymentReversalModel } from '../models/PaymentReversal.model';
import { SettlementModel, SettlementStatus } from '../models/Settlement.model';
import {
  SubscriptionModel,
  SubscriptionStatus,
} from '../models/Subscription.model';
import { UserModel } from '../models/User.model';
import { WaiverModel } from '../models/Waiver.model';

export class DashboardService {
  static async getOrgDashboard(
    orgId: Types.ObjectId,
    actorUid: string,
    actorRole: string
  ) {
    const isModerator = actorRole === OrgRole.MODERATOR;
    const paymentScope: Record<string, unknown> = {
      orgId,
      status: PaymentStatus.FINALIZED,
    };
    if (isModerator) {
      paymentScope.collectorId = new Types.ObjectId(actorUid);
    }

    const now = new Date();

    const [
      paymentAgg,
      duesAgg,
      overdueAgg,
      donorCreditAgg,
      waiverAgg,
      reversalAgg,
      activeDonorsCount,
      activeSubscriptionsCount,
      pendingCorrectionsCount,
      pendingSettlementsCount,
    ] = await Promise.all([
      PaymentModel.aggregate([
        { $match: paymentScope },
        {
          $group: {
            _id: null,
            totalCollectedPaisa: { $sum: '$amountPaisa' },
            totalOccasionalPaisa: {
              $sum: {
                $cond: [
                  { $eq: ['$donationType', DonationType.OCCASIONAL] },
                  '$amountPaisa',
                  0,
                ],
              },
            },
            totalMonthlyPaisa: {
              $sum: {
                $cond: [
                  { $eq: ['$donationType', DonationType.MONTHLY] },
                  '$amountPaisa',
                  0,
                ],
              },
            },
            cashCollectedPaisa: {
              $sum: { $cond: ['$isCash', '$amountPaisa', 0] },
            },
            nonCashCollectedPaisa: {
              $sum: { $cond: ['$isCash', 0, '$amountPaisa'] },
            },
            paymentsCount: { $sum: 1 },
          },
        },
      ]).exec(),
      MonthlyDueModel.aggregate([
        { $match: { orgId, remainingBalancePaisa: { $gt: 0 } } },
        {
          $group: {
            _id: null,
            totalOutstandingDuesPaisa: { $sum: '$remainingBalancePaisa' },
            outstandingDuesCount: { $sum: 1 },
          },
        },
      ]).exec(),
      MonthlyDueModel.aggregate([
        {
          $match: {
            orgId,
            remainingBalancePaisa: { $gt: 0 },
            overdueStartsAt: { $lte: now },
          },
        },
        {
          $group: {
            _id: null,
            overdueDuesPaisa: { $sum: '$remainingBalancePaisa' },
            overdueDuesCount: { $sum: 1 },
          },
        },
      ]).exec(),
      DonorModel.aggregate([
        { $match: { orgId, status: DonorStatus.ACTIVE } },
        {
          $group: {
            _id: null,
            totalDonorCreditPaisa: { $sum: '$creditBalancePaisa' },
          },
        },
      ]).exec(),
      isModerator
        ? Promise.resolve([])
        : WaiverModel.aggregate([
            { $match: { orgId } },
            {
              $group: {
                _id: null,
                totalWaivedPaisa: { $sum: '$waivedAmountPaisa' },
              },
            },
          ]).exec(),
      isModerator
        ? Promise.resolve([])
        : PaymentReversalModel.aggregate([
            { $match: { orgId } },
            {
              $group: {
                _id: null,
                totalReversedPaisa: { $sum: '$reversedAmountPaisa' },
                reversalsCount: { $sum: 1 },
              },
            },
          ]).exec(),
      DonorModel.countDocuments({ orgId, status: DonorStatus.ACTIVE }).exec(),
      SubscriptionModel.countDocuments({
        orgId,
        status: SubscriptionStatus.ACTIVE,
      }).exec(),
      CorrectionRequestModel.countDocuments({
        orgId,
        ...(isModerator ? { requestedBy: new Types.ObjectId(actorUid) } : {}),
        status: {
          $in: [
            CorrectionStatus.PENDING,
            CorrectionStatus.PENDING_SECOND_APPROVAL,
          ],
        },
      }).exec(),
      SettlementModel.countDocuments({
        orgId,
        ...(isModerator ? { collectorId: new Types.ObjectId(actorUid) } : {}),
        status: SettlementStatus.PENDING,
      }).exec(),
    ]);

    const p = paymentAgg[0] ?? {};
    const d = duesAgg[0] ?? {};
    const o = overdueAgg[0] ?? {};
    const c = donorCreditAgg[0] ?? {};
    const w = waiverAgg[0] ?? {};
    const r = reversalAgg[0] ?? {};

    return {
      scope: isModerator ? 'COLLECTOR_SELF' : 'ORGANIZATION',
      totalCollectedPaisa: (p.totalCollectedPaisa as number) ?? 0,
      totalOccasionalPaisa: (p.totalOccasionalPaisa as number) ?? 0,
      totalMonthlyPaisa: (p.totalMonthlyPaisa as number) ?? 0,
      cashCollectedPaisa: (p.cashCollectedPaisa as number) ?? 0,
      nonCashCollectedPaisa: (p.nonCashCollectedPaisa as number) ?? 0,
      paymentsCount: (p.paymentsCount as number) ?? 0,
      totalOutstandingDuesPaisa: (d.totalOutstandingDuesPaisa as number) ?? 0,
      outstandingDuesCount: (d.outstandingDuesCount as number) ?? 0,
      overdueDuesPaisa: (o.overdueDuesPaisa as number) ?? 0,
      overdueDuesCount: (o.overdueDuesCount as number) ?? 0,
      totalDonorCreditPaisa: (c.totalDonorCreditPaisa as number) ?? 0,
      totalWaivedPaisa: (w.totalWaivedPaisa as number) ?? 0,
      totalReversedPaisa: (r.totalReversedPaisa as number) ?? 0,
      reversalsCount: (r.reversalsCount as number) ?? 0,
      activeDonorsCount,
      activeSubscriptionsCount,
      pendingCorrectionsCount,
      pendingSettlementsCount,
    };
  }

  static async getDeveloperDashboard() {
    const [
      totalOrganizations,
      activeOrganizations,
      pendingOrganizations,
      suspendedOrganizations,
      totalUsers,
    ] = await Promise.all([
      OrganizationModel.countDocuments({}).exec(),
      OrganizationModel.countDocuments({ status: OrgStatus.ACTIVE }).exec(),
      OrganizationModel.countDocuments({
        status: OrgStatus.PENDING_SETUP,
      }).exec(),
      OrganizationModel.countDocuments({ status: OrgStatus.SUSPENDED }).exec(),
      UserModel.countDocuments({}).exec(),
    ]);

    return {
      totalOrganizations,
      activeOrganizations,
      pendingOrganizations,
      suspendedOrganizations,
      totalUsers,
    };
  }
}
