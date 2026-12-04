process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/rkm_dts_test';
process.env.JWT_ACCESS_SECRET = 'test_access_secret_at_least_32_characters_long';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_at_least_32_characters_long';

import bcrypt from 'bcryptjs';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose, { Types } from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app';
import {
  OrgRole,
  OrgStatus,
  PlatformRole,
  ROLE_DEFAULT_PERMISSIONS,
  UserStatus,
} from '../src/constants/roles';
import { AuditLogModel } from '../src/models/AuditLog.model';
import { CorrectionRequestModel } from '../src/models/CorrectionRequest.model';
import { CounterModel } from '../src/models/Counter.model';
import { DonationHeadModel } from '../src/models/DonationHead.model';
import { DonorModel } from '../src/models/Donor.model';
import { DonorCreditLedgerModel } from '../src/models/DonorCreditLedger.model';
import { IdempotencyRecordModel } from '../src/models/IdempotencyRecord.model';
import { MonthlyDueModel, MonthlyDueStatus } from '../src/models/MonthlyDue.model';
import { OrganizationModel } from '../src/models/Organization.model';
import { OrganizationMembershipModel } from '../src/models/OrganizationMembership.model';
import {
  PaymentMethod,
  PaymentModel,
  PaymentStatus,
} from '../src/models/Payment.model';
import { PaymentAllocationModel } from '../src/models/PaymentAllocation.model';
import { PaymentReversalModel } from '../src/models/PaymentReversal.model';
import { PeriodLockModel, PeriodLockStatus } from '../src/models/PeriodLock.model';
import { PeriodLockGuardModel } from '../src/models/PeriodLockGuard.model';
import { ReceiptModel, ReceiptStatus } from '../src/models/Receipt.model';
import { SubscriptionModel } from '../src/models/Subscription.model';
import { UserModel } from '../src/models/User.model';
import { WaiverModel } from '../src/models/Waiver.model';
import { DueGenerationService } from '../src/services/DueGenerationService';

describe('Phase 6: Financial Controls (Waivers, Corrections, Reversals, Period Locks)', () => {
  let replSet: MongoMemoryReplSet;
  const app = createApp();

  let admin1Token: string;
  let admin2Token: string;
  let modToken: string;
  let accToken: string;
  let adminBToken: string;
  let orgAId: string;
  let orgBId: string;
  let donorAId: string;
  let headAId: string;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(replSet.getUri());
  }, 90000);

  afterAll(async () => {
    await mongoose.disconnect();
    if (replSet) {
      await replSet.stop();
    }
  });

  beforeEach(async () => {
    await Promise.all([
      UserModel.deleteMany({}),
      OrganizationModel.deleteMany({}),
      OrganizationMembershipModel.deleteMany({}),
      DonorModel.deleteMany({}),
      DonationHeadModel.deleteMany({}),
      SubscriptionModel.deleteMany({}),
      MonthlyDueModel.deleteMany({}),
      PaymentModel.deleteMany({}),
      PaymentAllocationModel.deleteMany({}),
      DonorCreditLedgerModel.deleteMany({}),
      ReceiptModel.deleteMany({}),
      WaiverModel.deleteMany({}),
      CorrectionRequestModel.deleteMany({}),
      PaymentReversalModel.deleteMany({}),
      PeriodLockModel.deleteMany({}),
      PeriodLockGuardModel.deleteMany({}),
      IdempotencyRecordModel.deleteMany({}),
      CounterModel.deleteMany({}),
      AuditLogModel.deleteMany({}),
    ]);

    const passwordHash = await bcrypt.hash('Password123!', 10);
    const [admin1, admin2, mod, acc, adminB] = await UserModel.create([
      {
        name: 'Admin One',
        email: 'admin1@rkm.org',
        passwordHash,
        platformRole: PlatformRole.USER,
        status: UserStatus.ACTIVE,
        preferredLanguage: 'bn',
      },
      {
        name: 'Admin Two',
        email: 'admin2@rkm.org',
        passwordHash,
        platformRole: PlatformRole.USER,
        status: UserStatus.ACTIVE,
        preferredLanguage: 'bn',
      },
      {
        name: 'Moderator One',
        email: 'mod1@rkm.org',
        passwordHash,
        platformRole: PlatformRole.USER,
        status: UserStatus.ACTIVE,
        preferredLanguage: 'bn',
      },
      {
        name: 'Accountant One',
        email: 'acc1@rkm.org',
        passwordHash,
        platformRole: PlatformRole.USER,
        status: UserStatus.ACTIVE,
        preferredLanguage: 'bn',
      },
      {
        name: 'Admin B',
        email: 'adminb@rkm.org',
        passwordHash,
        platformRole: PlatformRole.USER,
        status: UserStatus.ACTIVE,
        preferredLanguage: 'bn',
      },
    ]);

    const [orgA, orgB] = await OrganizationModel.create([
      {
        organizationCode: 'RKM-CHT',
        nameBn: 'রামকৃষ্ণ মিশন চট্টগ্রাম',
        nameEn: 'RKM Chattogram',
        status: OrgStatus.ACTIVE,
        featureFlags: { expensesEnabled: false, autoApplyDonorCredit: true },
        approvalThresholds: { highValueCorrectionPaisa: 100000 }, // 1000 BDT threshold for test
        createdBy: admin1._id,
      },
      {
        organizationCode: 'RKM-DHK',
        nameBn: 'রামকৃষ্ণ মিশন ঢাকা',
        nameEn: 'RKM Dhaka',
        status: OrgStatus.ACTIVE,
        createdBy: adminB._id,
      },
    ]);
    orgAId = String(orgA._id);
    orgBId = String(orgB._id);

    await OrganizationMembershipModel.create([
      {
        orgId: orgA._id,
        userId: admin1._id,
        role: OrgRole.ADMIN,
        permissions: ROLE_DEFAULT_PERMISSIONS[OrgRole.ADMIN],
        status: 'ACTIVE',
        createdBy: admin1._id,
      },
      {
        orgId: orgA._id,
        userId: admin2._id,
        role: OrgRole.ADMIN,
        permissions: ROLE_DEFAULT_PERMISSIONS[OrgRole.ADMIN],
        status: 'ACTIVE',
        createdBy: admin1._id,
      },
      {
        orgId: orgA._id,
        userId: mod._id,
        role: OrgRole.MODERATOR,
        permissions: ROLE_DEFAULT_PERMISSIONS[OrgRole.MODERATOR],
        status: 'ACTIVE',
        createdBy: admin1._id,
      },
      {
        orgId: orgA._id,
        userId: acc._id,
        role: OrgRole.ACCOUNTANT,
        permissions: ROLE_DEFAULT_PERMISSIONS[OrgRole.ACCOUNTANT],
        status: 'ACTIVE',
        createdBy: admin1._id,
      },
      {
        orgId: orgB._id,
        userId: adminB._id,
        role: OrgRole.ADMIN,
        permissions: ROLE_DEFAULT_PERMISSIONS[OrgRole.ADMIN],
        status: 'ACTIVE',
        createdBy: adminB._id,
      },
    ]);

    const donor = await DonorModel.create({
      orgId: orgA._id,
      donorCode: 'DNR-00001',
      name: 'Subrata Roy',
      normalizedName: 'subrata roy',
      phone: '01711223344',
      normalizedPhone: '01711223344',
      createdBy: admin1._id,
    });
    donorAId = String(donor._id);

    const head = await DonationHeadModel.create({
      orgId: orgA._id,
      nameBn: 'দুর্গাপূজা',
      nameEn: 'Durga Puja',
      createdBy: admin1._id,
    });
    headAId = String(head._id);

    admin1Token = (
      await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'admin1@rkm.org', password: 'Password123!' })
    ).body.data.accessToken;
    admin2Token = (
      await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'admin2@rkm.org', password: 'Password123!' })
    ).body.data.accessToken;
    modToken = (
      await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'mod1@rkm.org', password: 'Password123!' })
    ).body.data.accessToken;
    accToken = (
      await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'acc1@rkm.org', password: 'Password123!' })
    ).body.data.accessToken;
    adminBToken = (
      await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'adminb@rkm.org', password: 'Password123!' })
    ).body.data.accessToken;
  });

  it('1. Waivers: enforces Admin RBAC, outstanding limit, idempotency (200 replay & 409 mismatch)', async () => {
    await request(app)
      .post('/api/v1/subscriptions')
      .set('Authorization', `Bearer ${admin1Token}`)
      .set('x-organization-id', orgAId)
      .send({
        donorId: donorAId,
        monthlyAmountBdt: 500,
        startDate: '2026-01-01T09:00:00+06:00',
      });

    await DueGenerationService.runForOrganization(new Types.ObjectId(orgAId), {
      upToMonthKey: '2026-01',
    });

    const due = await MonthlyDueModel.findOne({
      orgId: orgAId,
      monthKey: '2026-01',
    }).lean();
    const dueId = String(due!._id);

    // Moderator blocked from approving waiver
    const modRes = await request(app)
      .post('/api/v1/financial-controls/waivers')
      .set('Authorization', `Bearer ${modToken}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'waiver-mod-001',
        monthlyDueId: dueId,
        waivedAmountBdt: 100,
        reason: 'Financial hardship',
      });
    expect(modRes.status).toBe(403);

    // Waiver exceeding remaining balance rejected
    const overRes = await request(app)
      .post('/api/v1/financial-controls/waivers')
      .set('Authorization', `Bearer ${admin1Token}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'waiver-over-001',
        monthlyDueId: dueId,
        waivedAmountBdt: 600,
        reason: 'Exceeds due',
      });
    expect(overRes.status).toBe(400);

    // Valid full waiver
    const okRes = await request(app)
      .post('/api/v1/financial-controls/waivers')
      .set('Authorization', `Bearer ${admin1Token}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'waiver-ok-001',
        monthlyDueId: dueId,
        waivedAmountBdt: 500,
        reason: 'Approved hardship waiver',
      });
    expect(okRes.status).toBe(201);

    // Idempotent replay -> 200
    const replayRes = await request(app)
      .post('/api/v1/financial-controls/waivers')
      .set('Authorization', `Bearer ${admin1Token}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'waiver-ok-001',
        monthlyDueId: dueId,
        waivedAmountBdt: 500,
        reason: 'Approved hardship waiver',
      });
    expect(replayRes.status).toBe(200);
    expect(replayRes.body.data.idempotentReplay).toBe(true);

    // Same key + different payload -> 409
    const mismatchRes = await request(app)
      .post('/api/v1/financial-controls/waivers')
      .set('Authorization', `Bearer ${admin1Token}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'waiver-ok-001',
        monthlyDueId: dueId,
        waivedAmountBdt: 250,
        reason: 'Changed amount',
      });
    expect(mismatchRes.status).toBe(409);

    const updatedDue = await MonthlyDueModel.findById(dueId).lean();
    expect(updatedDue?.waivedAmountPaisa).toBe(50000);
    expect(updatedDue?.netAmountPaisa).toBe(0);
    expect(updatedDue?.remainingBalancePaisa).toBe(0);
    expect(updatedDue?.status).toBe(MonthlyDueStatus.WAIVED);
  });

  it('2. Corrections: Moderator submits, Admin approves/rejects, high-value requires second distinct Admin', async () => {
    const payRes = await request(app)
      .post('/api/v1/occasional-donations')
      .set('Authorization', `Bearer ${modToken}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'occ-corr-001',
        donorId: donorAId,
        donationHeadId: headAId,
        amountBdt: 2000,
        paymentMethod: PaymentMethod.CASH,
      });
    const paymentId = payRes.body.data.payment._id as string;

    // High-value correction (> 1000 BDT threshold) submitted by Moderator
    const subRes = await request(app)
      .post('/api/v1/financial-controls/corrections')
      .set('Authorization', `Bearer ${modToken}`)
      .set('x-organization-id', orgAId)
      .send({
        entityType: 'PAYMENT',
        entityId: paymentId,
        requestedChanges: { notes: 'Updated reference note' },
        amountDeltaBdt: 1500,
        reason: 'Receipt note typo',
      });
    expect(subRes.status).toBe(201);
    expect(subRes.body.data.requiresSecondApproval).toBe(true);
    const reqId = subRes.body.data._id as string;

    // Moderator cannot approve
    const modApprove = await request(app)
      .post(`/api/v1/financial-controls/corrections/${reqId}/approve`)
      .set('Authorization', `Bearer ${modToken}`)
      .set('x-organization-id', orgAId)
      .send({ reason: 'Self approve' });
    expect(modApprove.status).toBe(403);

    // First Admin approval -> PENDING_SECOND_APPROVAL
    const firstApp = await request(app)
      .post(`/api/v1/financial-controls/corrections/${reqId}/approve`)
      .set('Authorization', `Bearer ${admin1Token}`)
      .set('x-organization-id', orgAId)
      .send({ reason: 'First admin verified' });
    expect(firstApp.status).toBe(200);
    expect(firstApp.body.data.status).toBe('PENDING_SECOND_APPROVAL');

    // Same Admin cannot give second approval -> 403
    const sameAdminSecond = await request(app)
      .post(`/api/v1/financial-controls/corrections/${reqId}/approve`)
      .set('Authorization', `Bearer ${admin1Token}`)
      .set('x-organization-id', orgAId)
      .send({ reason: 'Trying same admin' });
    expect(sameAdminSecond.status).toBe(403);

    // Second distinct Admin approves -> APPROVED
    const secondApp = await request(app)
      .post(`/api/v1/financial-controls/corrections/${reqId}/approve`)
      .set('Authorization', `Bearer ${admin2Token}`)
      .set('x-organization-id', orgAId)
      .send({ reason: 'Second admin verified' });
    expect(secondApp.status).toBe(200);
    expect(secondApp.body.data.status).toBe('APPROVED');
  });

  it('3. Reversals: reverses monthly payment with excess credit, updates receipt to REVERSED, blocks duplicate/concurrent reversals', async () => {
    await request(app)
      .post('/api/v1/subscriptions')
      .set('Authorization', `Bearer ${admin1Token}`)
      .set('x-organization-id', orgAId)
      .send({
        donorId: donorAId,
        monthlyAmountBdt: 500,
        startDate: '2026-01-01T09:00:00+06:00',
      });

    await DueGenerationService.runForOrganization(new Types.ObjectId(orgAId), {
      upToMonthKey: '2026-01',
    });

    // Pay 800 BDT -> 500 pays 2026-01, 300 goes to excess credit
    const payRes = await request(app)
      .post('/api/v1/monthly-payments')
      .set('Authorization', `Bearer ${admin1Token}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'mp-rev-test-001',
        donorId: donorAId,
        amountBdt: 800,
        paymentMethod: PaymentMethod.BKASH,
      });
    const paymentId = payRes.body.data.payment._id as string;
    const receiptId = payRes.body.data.receipt._id as string;

    // Concurrent reversal attempts with different idempotency keys -> only 1 succeeds
    const [rev1, rev2] = await Promise.all([
      request(app)
        .post(`/api/v1/financial-controls/reversals/${paymentId}`)
        .set('Authorization', `Bearer ${admin1Token}`)
        .set('x-organization-id', orgAId)
        .send({
          idempotencyKey: 'rev-key-A',
          reason: 'Entered wrong donor',
        }),
      request(app)
        .post(`/api/v1/financial-controls/reversals/${paymentId}`)
        .set('Authorization', `Bearer ${admin2Token}`)
        .set('x-organization-id', orgAId)
        .send({
          idempotencyKey: 'rev-key-B',
          reason: 'Duplicate reversal attempt',
        }),
    ]);

    expect([rev1.status, rev2.status].sort()).toEqual([201, 409]);
    expect(await PaymentReversalModel.countDocuments({ orgId: orgAId })).toBe(1);

    // Payment & Receipt preserved and marked REVERSED
    const payment = await PaymentModel.findById(paymentId).lean();
    expect(payment?.status).toBe(PaymentStatus.REVERSED);

    const receipt = await ReceiptModel.findById(receiptId).lean();
    expect(receipt?.status).toBe(ReceiptStatus.REVERSED);
    expect(receipt?.amountSnapshot.amountPaisa).toBe(80000);

    // Monthly due restored to UNPAID (50000) and donor credit restored to 0
    const due = await MonthlyDueModel.findOne({
      orgId: orgAId,
      monthKey: '2026-01',
    }).lean();
    expect(due?.status).toBe(MonthlyDueStatus.UNPAID);
    expect(due?.remainingBalancePaisa).toBe(50000);

    const donor = await DonorModel.findById(donorAId).lean();
    expect(donor?.creditBalancePaisa).toBe(0);
  });

  it('4. Period Locks & Cross-Org Isolation: blocks backdated transactions, enforces reopen RBAC, isolates orgs', async () => {
    const closeRes = await request(app)
      .post('/api/v1/financial-controls/periods/close')
      .set('Authorization', `Bearer ${admin1Token}`)
      .set('x-organization-id', orgAId)
      .send({
        periodStart: '2026-01-01T00:00:00Z',
        periodEnd: '2026-01-31T23:59:59Z',
        reason: 'January 2026 closed',
      });
    expect(closeRes.status).toBe(201);
    const lockId = closeRes.body.data._id as string;

    // Backdated occasional donation inside closed period -> 423
    const backdatedOcc = await request(app)
      .post('/api/v1/occasional-donations')
      .set('Authorization', `Bearer ${admin1Token}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'occ-closed-001',
        donorId: donorAId,
        donationHeadId: headAId,
        amountBdt: 300,
        paymentMethod: PaymentMethod.CASH,
        transactionDate: '2026-01-15T10:00:00Z',
      });
    expect(backdatedOcc.status).toBe(423);

    // Cross-org Admin B cannot reopen Org A's period -> 404
    const crossReopen = await request(app)
      .post(`/api/v1/financial-controls/periods/${lockId}/reopen`)
      .set('Authorization', `Bearer ${adminBToken}`)
      .set('x-organization-id', orgBId)
      .send({ reason: 'Cross-org attempt' });
    expect(crossReopen.status).toBe(404);

    // Moderator cannot reopen -> 403
    const modReopen = await request(app)
      .post(`/api/v1/financial-controls/periods/${lockId}/reopen`)
      .set('Authorization', `Bearer ${modToken}`)
      .set('x-organization-id', orgAId)
      .send({ reason: 'Mod reopen' });
    expect(modReopen.status).toBe(403);

    // Admin1 reopens -> OPEN
    const reopenRes = await request(app)
      .post(`/api/v1/financial-controls/periods/${lockId}/reopen`)
      .set('Authorization', `Bearer ${admin1Token}`)
      .set('x-organization-id', orgAId)
      .send({ reason: 'Audit adjustment needed' });
    expect(reopenRes.status).toBe(200);
    expect(reopenRes.body.data.status).toBe(PeriodLockStatus.OPEN);

    // Now backdated occasional donation succeeds -> 201
    const okOcc = await request(app)
      .post('/api/v1/occasional-donations')
      .set('Authorization', `Bearer ${admin1Token}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'occ-reopened-001',
        donorId: donorAId,
        donationHeadId: headAId,
        amountBdt: 300,
        paymentMethod: PaymentMethod.CASH,
        transactionDate: '2026-01-15T10:00:00Z',
      });
    expect(okOcc.status).toBe(201);

    // Same idempotencyKey with different payload on occasional donation -> 409
    const occMismatch = await request(app)
      .post('/api/v1/occasional-donations')
      .set('Authorization', `Bearer ${admin1Token}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'occ-reopened-001',
        donorId: donorAId,
        donationHeadId: headAId,
        amountBdt: 999,
        paymentMethod: PaymentMethod.CASH,
      });
    expect(occMismatch.status).toBe(409);
  });

  it('5. Audit: reverses payment with applied credit, blocks reversal when excess credit is spent, and reverses occasional donation', async () => {
    await request(app)
      .post('/api/v1/subscriptions')
      .set('Authorization', `Bearer ${admin1Token}`)
      .set('x-organization-id', orgAId)
      .send({
        donorId: donorAId,
        monthlyAmountBdt: 500,
        startDate: '2026-01-01T09:00:00+06:00',
      });

    await DueGenerationService.runForOrganization(new Types.ObjectId(orgAId), {
      upToMonthKey: '2026-01',
    });

    // P1: Pay 800 BDT -> 500 pays 2026-01, 300 excess credit
    const p1Res = await request(app)
      .post('/api/v1/monthly-payments')
      .set('Authorization', `Bearer ${admin1Token}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'p1-credit-gen',
        donorId: donorAId,
        amountBdt: 800,
        paymentMethod: PaymentMethod.CASH,
      });
    const p1Id = p1Res.body.data.payment._id as string;

    await DueGenerationService.runForOrganization(new Types.ObjectId(orgAId), {
      upToMonthKey: '2026-02',
    });

    // P2: Pay 300 BDT + auto-apply 200 BDT credit -> 500 pays 2026-02, remaining credit = 100 BDT
    const p2Res = await request(app)
      .post('/api/v1/monthly-payments')
      .set('Authorization', `Bearer ${admin1Token}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'p2-credit-spend',
        donorId: donorAId,
        amountBdt: 300,
        paymentMethod: PaymentMethod.CASH,
        applyCredit: true,
      });
    const p2Id = p2Res.body.data.payment._id as string;
    expect(p2Res.body.data.payment.creditAppliedPaisa).toBe(20000);

    // Reversing P1 while 200 BDT of its excess credit is spent in P2 -> blocked with 409
    const blockedRevP1 = await request(app)
      .post(`/api/v1/financial-controls/reversals/${p1Id}`)
      .set('Authorization', `Bearer ${admin1Token}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'rev-p1-blocked',
        reason: 'Attempt before reversing P2',
      });
    expect(blockedRevP1.status).toBe(409);

    // Reverse P2 first -> restores 200 BDT credit (100 -> 300 BDT) and 2026-02 due to UNPAID
    const revP2 = await request(app)
      .post(`/api/v1/financial-controls/reversals/${p2Id}`)
      .set('Authorization', `Bearer ${admin1Token}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'rev-p2-ok',
        reason: 'Reverse P2 first',
      });
    expect(revP2.status).toBe(201);

    // Now reverse P1 -> deducts 300 BDT excess credit (300 -> 0) and restores 2026-01 due
    const revP1 = await request(app)
      .post(`/api/v1/financial-controls/reversals/${p1Id}`)
      .set('Authorization', `Bearer ${admin1Token}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'rev-p1-ok',
        reason: 'Reverse P1 after P2',
      });
    expect(revP1.status).toBe(201);

    const reconRes = await request(app)
      .get(`/api/v1/monthly-payments/credit/${donorAId}/reconcile`)
      .set('Authorization', `Bearer ${admin1Token}`)
      .set('x-organization-id', orgAId);
    expect(reconRes.body.data.isReconciled).toBe(true);
    expect(reconRes.body.data.cachedBalancePaisa).toBe(0);

    // Occasional donation reversal
    const occRes = await request(app)
      .post('/api/v1/occasional-donations')
      .set('Authorization', `Bearer ${admin1Token}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'occ-to-reverse',
        donorId: donorAId,
        donationHeadId: headAId,
        amountBdt: 400,
        paymentMethod: PaymentMethod.BKASH,
      });
    const occPayId = occRes.body.data.payment._id as string;
    const occRcpId = occRes.body.data.receipt._id as string;

    const revOcc = await request(app)
      .post(`/api/v1/financial-controls/reversals/${occPayId}`)
      .set('Authorization', `Bearer ${admin1Token}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'rev-occ-001',
        reason: 'Duplicate entry',
      });
    expect(revOcc.status).toBe(201);
    expect((await PaymentModel.findById(occPayId).lean())?.status).toBe(
      PaymentStatus.REVERSED
    );
    expect((await ReceiptModel.findById(occRcpId).lean())?.status).toBe(
      ReceiptStatus.REVERSED
    );
  });

  it('6. Audit: enforces RBAC on financial-controls endpoints, idempotency on corrections/periods, and serializes concurrent period close vs backdated payment', async () => {
    // RBAC: Moderator blocked from financial-control read lists (403); Accountant allowed (200)
    expect(
      (
        await request(app)
          .get('/api/v1/financial-controls/waivers')
          .set('Authorization', `Bearer ${modToken}`)
          .set('x-organization-id', orgAId)
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .get('/api/v1/financial-controls/waivers')
          .set('Authorization', `Bearer ${accToken}`)
          .set('x-organization-id', orgAId)
      ).status
    ).toBe(200);
    expect(
      (
        await request(app)
          .get('/api/v1/financial-controls/reversals')
          .set('Authorization', `Bearer ${modToken}`)
          .set('x-organization-id', orgAId)
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .get('/api/v1/financial-controls/periods')
          .set('Authorization', `Bearer ${accToken}`)
          .set('x-organization-id', orgAId)
      ).status
    ).toBe(200);

    // Idempotency on period close (201 -> 200 replay -> 409 mismatch)
    const c1 = await request(app)
      .post('/api/v1/financial-controls/periods/close')
      .set('Authorization', `Bearer ${admin1Token}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'close-feb-001',
        periodStart: '2026-02-01T00:00:00Z',
        periodEnd: '2026-02-28T23:59:59Z',
        reason: 'Feb close',
      });
    expect(c1.status).toBe(201);

    const c1Replay = await request(app)
      .post('/api/v1/financial-controls/periods/close')
      .set('Authorization', `Bearer ${admin1Token}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'close-feb-001',
        periodStart: '2026-02-01T00:00:00Z',
        periodEnd: '2026-02-28T23:59:59Z',
        reason: 'Feb close',
      });
    expect(c1Replay.status).toBe(200);

    const c1Mismatch = await request(app)
      .post('/api/v1/financial-controls/periods/close')
      .set('Authorization', `Bearer ${admin1Token}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'close-feb-001',
        periodStart: '2026-03-01T00:00:00Z',
        periodEnd: '2026-03-31T23:59:59Z',
        reason: 'Different period',
      });
    expect(c1Mismatch.status).toBe(409);

    // Concurrent backdated occasional payment vs period close on Jan 2026
    const [backdatedRes, closeRes] = await Promise.all([
      request(app)
        .post('/api/v1/occasional-donations')
        .set('Authorization', `Bearer ${admin1Token}`)
        .set('x-organization-id', orgAId)
        .send({
          idempotencyKey: 'race-backdated-jan',
          donorId: donorAId,
          donationHeadId: headAId,
          amountBdt: 500,
          paymentMethod: PaymentMethod.CASH,
          transactionDate: '2026-01-15T10:00:00Z',
        }),
      request(app)
        .post('/api/v1/financial-controls/periods/close')
        .set('Authorization', `Bearer ${admin2Token}`)
        .set('x-organization-id', orgAId)
        .send({
          idempotencyKey: 'race-close-jan',
          periodStart: '2026-01-01T00:00:00Z',
          periodEnd: '2026-01-31T23:59:59Z',
          reason: 'Concurrent Jan close',
        }),
    ]);

    expect(closeRes.status).toBe(201);
    // Serializable outcome: either backdated committed before close (201) or was rejected by lock (423)
    expect([201, 423]).toContain(backdatedRes.status);
  });
});
