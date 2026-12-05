import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { connectDatabase, disconnectDatabase } from '../config/database';
import {
  MembershipStatus,
  OrgRole,
  OrgStatus,
  PlatformRole,
  ROLE_DEFAULT_PERMISSIONS,
  UserStatus,
} from '../constants/roles';
import { CampaignModel } from '../models/Campaign.model';
import { nextOrgSequence } from '../models/Counter.model';
import {
  DonationHeadModel,
  DonationHeadStatus,
} from '../models/DonationHead.model';
import { DonorModel, DonorStatus } from '../models/Donor.model';
import {
  AssignmentScopeType,
  ModeratorAssignmentModel,
} from '../models/ModeratorAssignment.model';
import { OrganizationModel } from '../models/Organization.model';
import { OrganizationMembershipModel } from '../models/OrganizationMembership.model';
import {
  SubscriptionModel,
  SubscriptionStatus,
} from '../models/Subscription.model';
import { SubscriptionAmountHistoryModel } from '../models/SubscriptionAmountHistory.model';
import { UserModel } from '../models/User.model';
import { computeFirstEligibleMonthKey } from '../utils/bdCalendar';

async function upsertDemoUser(input: {
  name: string;
  email: string;
  password: string;
  platformRole: PlatformRole;
}) {
  const existing = await UserModel.findOne({ email: input.email }).exec();
  if (existing) {
    return existing;
  }
  const passwordHash = await bcrypt.hash(input.password, 12);
  return UserModel.create({
    name: input.name,
    email: input.email,
    passwordHash,
    platformRole: input.platformRole,
    status: UserStatus.ACTIVE,
    preferredLanguage: 'bn',
  });
}

async function seedDemoData() {
  await connectDatabase();

  try {
    const dev = await upsertDemoUser({
      name: 'RKM DTS Developer',
      email: 'dev@rkmdts.org',
      password: 'DevDemo@2026!',
      platformRole: PlatformRole.DEVELOPER,
    });

    const admin = await upsertDemoUser({
      name: 'Swami Admin',
      email: 'admin@rkmdts.org',
      password: 'AdminDemo@2026!',
      platformRole: PlatformRole.USER,
    });

    const mod = await upsertDemoUser({
      name: 'Sevak Moderator',
      email: 'mod@rkmdts.org',
      password: 'ModDemo@2026!',
      platformRole: PlatformRole.USER,
    });

    const accountant = await upsertDemoUser({
      name: 'Ashram Accountant',
      email: 'accountant@rkmdts.org',
      password: 'AccDemo@2026!',
      platformRole: PlatformRole.USER,
    });

    let org = await OrganizationModel.findOne({
      organizationCode: 'RKM-CHT',
    }).exec();
    if (!org) {
      org = await OrganizationModel.create({
        organizationCode: 'RKM-CHT',
        nameBn: 'রামকৃষ্ণ মিশন চট্টগ্রাম',
        nameEn: 'Ramakrishna Mission Chattogram',
        organizationType: 'BRANCH',
        status: OrgStatus.ACTIVE,
        profile: {
          address: 'Chattogram, Bangladesh',
          timezone: 'Asia/Dhaka',
          currency: 'BDT',
        },
        featureFlags: {
          expensesEnabled: false,
          autoApplyDonorCredit: true,
        },
        createdBy: dev._id,
      });
    }

    const rolesToEnsure: Array<{
      userId: mongoose.Types.ObjectId;
      role: OrgRole;
    }> = [
      { userId: admin._id, role: OrgRole.ADMIN },
      { userId: mod._id, role: OrgRole.MODERATOR },
      { userId: accountant._id, role: OrgRole.ACCOUNTANT },
    ];

    for (const item of rolesToEnsure) {
      await OrganizationMembershipModel.findOneAndUpdate(
        { orgId: org._id, userId: item.userId },
        {
          $setOnInsert: {
            orgId: org._id,
            userId: item.userId,
            role: item.role,
            permissions: ROLE_DEFAULT_PERMISSIONS[item.role],
            status: MembershipStatus.ACTIVE,
            createdBy: admin._id,
          },
        },
        { upsert: true, new: true }
      ).exec();
    }

    // Ensure Moderator has an active ALL assignment so demo workflows work immediately
    const existingAssign = await ModeratorAssignmentModel.findOne({
      orgId: org._id,
      moderatorUserId: mod._id,
      isActive: true,
    }).exec();
    if (!existingAssign) {
      await ModeratorAssignmentModel.create({
        orgId: org._id,
        moderatorUserId: mod._id,
        scopeType: AssignmentScopeType.ALL,
        areas: [],
        donorIds: [],
        isActive: true,
        notes: 'Demo full-org collection scope',
        assignedBy: admin._id,
        assignedAt: new Date(),
      });
    }

    // Demo Donation Heads & Campaign
    let head = await DonationHeadModel.findOne({
      orgId: org._id,
      nameEn: 'Durga Puja',
    }).exec();
    if (!head) {
      head = await DonationHeadModel.create({
        orgId: org._id,
        nameBn: 'দুর্গাপূজা',
        nameEn: 'Durga Puja',
        description: 'Annual Sri Sri Durga Puja Seva',
        status: DonationHeadStatus.ACTIVE,
        createdBy: admin._id,
      });
    }

    const head2 = await DonationHeadModel.findOne({
      orgId: org._id,
      nameEn: 'Poor Feeding (Daridra Narayan Seva)',
    }).exec();
    if (!head2) {
      await DonationHeadModel.create({
        orgId: org._id,
        nameBn: 'দরিদ্র নারায়ণ সেবা',
        nameEn: 'Poor Feeding (Daridra Narayan Seva)',
        description: 'Monthly charitable food distribution',
        status: DonationHeadStatus.ACTIVE,
        createdBy: admin._id,
      });
    }

    const existingCamp = await CampaignModel.findOne({
      orgId: org._id,
      nameEn: 'Durga Puja 2026',
    }).exec();
    if (!existingCamp) {
      await CampaignModel.create({
        orgId: org._id,
        nameBn: 'দুর্গাপূজা ২০২৬',
        nameEn: 'Durga Puja 2026',
        donationHeadId: head._id,
        startDate: new Date('2026-09-01T00:00:00+06:00'),
        targetAmountPaisa: 50000000, // 500,000 BDT
        status: 'ACTIVE',
        createdBy: admin._id,
      });
    }

    // Demo Donors
    let donor1 = await DonorModel.findOne({
      orgId: org._id,
      normalizedName: 'subrata roy',
    }).exec();
    if (!donor1) {
      const seq = await nextOrgSequence(org._id, 'DONOR');
      donor1 = await DonorModel.create({
        orgId: org._id,
        donorCode: `DNR-${String(seq).padStart(5, '0')}`,
        name: 'Subrata Roy',
        normalizedName: 'subrata roy',
        phone: '01711223344',
        normalizedPhone: '+8801711223344',
        area: 'Panchlaish',
        district: 'Chattogram',
        division: 'Chattogram',
        communicationConsent: true,
        status: DonorStatus.ACTIVE,
        createdBy: admin._id,
      });
    }

    const donor2 = await DonorModel.findOne({
      orgId: org._id,
      normalizedName: 'anirban sen',
    }).exec();
    if (!donor2) {
      const seq = await nextOrgSequence(org._id, 'DONOR');
      await DonorModel.create({
        orgId: org._id,
        donorCode: `DNR-${String(seq).padStart(5, '0')}`,
        name: 'Anirban Sen',
        normalizedName: 'anirban sen',
        phone: '01811223344',
        normalizedPhone: '+8801811223344',
        area: 'Halishahar',
        district: 'Chattogram',
        division: 'Chattogram',
        communicationConsent: true,
        status: DonorStatus.ACTIVE,
        createdBy: admin._id,
      });
    }

    // Demo Subscription for Subrata Roy
    const existingSub = await SubscriptionModel.findOne({
      orgId: org._id,
      donorId: donor1._id,
    }).exec();
    if (!existingSub) {
      const seq = await nextOrgSequence(org._id, 'SUB');
      const startDate = new Date('2026-10-01T09:00:00+06:00');
      const firstMonth = computeFirstEligibleMonthKey(startDate);
      const sub = await SubscriptionModel.create({
        orgId: org._id,
        donorId: donor1._id,
        subscriptionCode: `SUB-${String(seq).padStart(5, '0')}`,
        monthlyAmountPaisa: 50000, // 500 BDT
        startDate,
        firstEligibleMonthKey: firstMonth,
        nextEligibleMonthKey: firstMonth,
        collectorId: mod._id,
        status: SubscriptionStatus.ACTIVE,
        createdBy: admin._id,
      });

      await SubscriptionAmountHistoryModel.create({
        orgId: org._id,
        subscriptionId: sub._id,
        previousAmountPaisa: null,
        newAmountPaisa: 50000,
        effectiveFromMonthKey: firstMonth,
        reason: 'Initial demo subscription',
        changedBy: admin._id,
        changedAt: new Date(),
      });
    }

    console.log('Demo data seeded successfully in database rkm_dts.');
  } finally {
    await disconnectDatabase();
  }
}

seedDemoData().catch((err) => {
  console.error('Demo seed failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
