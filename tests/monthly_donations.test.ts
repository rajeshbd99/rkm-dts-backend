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
import { CounterModel } from '../src/models/Counter.model';
import { DonorModel } from '../src/models/Donor.model';
import {
  CreditEntryType,
  DonorCreditLedgerModel,
} from '../src/models/DonorCreditLedger.model';
import { JobExecutionLogModel } from '../src/models/JobExecutionLog.model';
import { JobLockModel } from '../src/models/JobLock.model';
import { MonthlyDueModel, MonthlyDueStatus } from '../src/models/MonthlyDue.model';
import { OrganizationModel } from '../src/models/Organization.model';
import { OrganizationMembershipModel } from '../src/models/OrganizationMembership.model';
import { PaymentMethod, PaymentModel } from '../src/models/Payment.model';
import { PaymentAllocationModel } from '../src/models/PaymentAllocation.model';
import { ReceiptModel } from '../src/models/Receipt.model';
import {
  SubscriptionModel,
  SubscriptionStatus,
} from '../src/models/Subscription.model';
import { SubscriptionAmountHistoryModel } from '../src/models/SubscriptionAmountHistory.model';
import { UserModel } from '../src/models/User.model';
import { DueGenerationService } from '../src/services/DueGenerationService';
import { MonthlyPaymentService } from '../src/services/MonthlyPaymentService';

describe('Phase 5: Monthly Donations, Subscriptions, Due Generation & Credit Ledger', () => {
  let replSet: MongoMemoryReplSet;
  const app = createApp();

  let adminAToken: string;
  let adminAId: string;
  let adminBToken: string;
  let orgAId: string;
  let orgBId: string;
  let donorAId: string;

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
      SubscriptionModel.deleteMany({}),
      SubscriptionAmountHistoryModel.deleteMany({}),
      MonthlyDueModel.deleteMany({}),
      PaymentModel.deleteMany({}),
      PaymentAllocationModel.deleteMany({}),
      DonorCreditLedgerModel.deleteMany({}),
      ReceiptModel.deleteMany({}),
      CounterModel.deleteMany({}),
      JobLockModel.deleteMany({}),
      JobExecutionLogModel.deleteMany({}),
      AuditLogModel.deleteMany({}),
    ]);

    const passwordHash = await bcrypt.hash('Password123!', 10);
    const [adminA, adminB] = await UserModel.create([
      {
        name: 'Admin A',
        email: 'adminA@rkm.org',
        passwordHash,
        platformRole: PlatformRole.USER,
        status: UserStatus.ACTIVE,
        preferredLanguage: 'bn',
      },
      {
        name: 'Admin B',
        email: 'adminB@rkm.org',
        passwordHash,
        platformRole: PlatformRole.USER,
        status: UserStatus.ACTIVE,
        preferredLanguage: 'bn',
      },
    ]);
    adminAId = String(adminA._id);

    const [orgA, orgB] = await OrganizationModel.create([
      {
        organizationCode: 'RKM-CHT',
        nameBn: 'রামকৃষ্ণ মিশন চট্টগ্রাম',
        nameEn: 'RKM Chattogram',
        status: OrgStatus.ACTIVE,
        featureFlags: { expensesEnabled: false, autoApplyDonorCredit: true },
        createdBy: adminA._id,
      },
      {
        organizationCode: 'RKM-DHK',
        nameBn: 'রামকৃষ্ণ মিশন ঢাকা',
        nameEn: 'RKM Dhaka',
        status: OrgStatus.ACTIVE,
        featureFlags: { expensesEnabled: false, autoApplyDonorCredit: true },
        createdBy: adminB._id,
      },
    ]);
    orgAId = String(orgA._id);
    orgBId = String(orgB._id);

    await OrganizationMembershipModel.create([
      {
        orgId: orgA._id,
        userId: adminA._id,
        role: OrgRole.ADMIN,
        permissions: ROLE_DEFAULT_PERMISSIONS[OrgRole.ADMIN],
        status: 'ACTIVE',
        createdBy: adminA._id,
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
      createdBy: adminA._id,
    });
    donorAId = String(donor._id);

    const loginA = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'adminA@rkm.org', password: 'Password123!' });
    adminAToken = loginA.body.data.accessToken;

    const loginB = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'adminB@rkm.org', password: 'Password123!' });
    adminBToken = loginB.body.data.accessToken;
  });

  it('1-3: validates subscription creation, enforces no-proration (20 Oct -> Nov), and generates dues for correct month', async () => {
    const invalidRes = await request(app)
      .post('/api/v1/subscriptions')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({ donorId: donorAId, monthlyAmountBdt: 0 });
    expect(invalidRes.status).toBe(400);

    // 20 October 2026 in Asia/Dhaka -> firstEligibleMonthKey = 2026-11 (no proration)
    const createRes = await request(app)
      .post('/api/v1/subscriptions')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({
        donorId: donorAId,
        monthlyAmountBdt: 500,
        startDate: '2026-10-20T10:00:00+06:00',
      });
    expect(createRes.status).toBe(201);
    expect(createRes.body.data.firstEligibleMonthKey).toBe('2026-11');
    expect(createRes.body.data.monthlyAmountPaisa).toBe(50000);

    // Due generation up to 2026-10 should create 0 dues
    const octGen = await DueGenerationService.runForOrganization(
      new Types.ObjectId(orgAId),
      { upToMonthKey: '2026-10' }
    );
    expect(octGen.createdDuesCount).toBe(0);

    // Due generation up to 2026-11 should create 1 due (2026-11)
    const novGen = await DueGenerationService.runForOrganization(
      new Types.ObjectId(orgAId),
      { upToMonthKey: '2026-11' }
    );
    expect(novGen.createdDuesCount).toBe(1);

    const dues = await MonthlyDueModel.find({ orgId: orgAId }).lean();
    expect(dues).toHaveLength(1);
    expect(dues[0].monthKey).toBe('2026-11');
    expect(dues[0].originalAmountPaisa).toBe(50000);
  });

  it('4: derives overdue boundary at 5th/6th 00:00 Asia/Dhaka without shifting for weekends', async () => {
    await request(app)
      .post('/api/v1/subscriptions')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({
        donorId: donorAId,
        monthlyAmountBdt: 300,
        startDate: '2026-11-01T09:00:00+06:00',
      });

    await DueGenerationService.runForOrganization(new Types.ObjectId(orgAId), {
      upToMonthKey: '2026-11',
    });

    // 5 Nov 2026 23:59:59 +06:00 -> NOT overdue
    const beforeBoundary = await DueGenerationService.listDues(
      new Types.ObjectId(orgAId),
      { page: 1, limit: 20, overdueOnly: false },
      new Date('2026-11-05T23:59:59+06:00')
    );
    expect(beforeBoundary.items[0].isOverdue).toBe(false);

    // 6 Nov 2026 00:00:00 +06:00 -> OVERDUE
    const atBoundary = await DueGenerationService.listDues(
      new Types.ObjectId(orgAId),
      { page: 1, limit: 20, overdueOnly: false },
      new Date('2026-11-06T00:00:00+06:00')
    );
    expect(atBoundary.items[0].isOverdue).toBe(true);
  });

  it('5-7: pause generates no dues, resume starts from next eligible month, cancel preserves existing records', async () => {
    const subRes = await request(app)
      .post('/api/v1/subscriptions')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({
        donorId: donorAId,
        monthlyAmountBdt: 400,
        startDate: '2026-01-01T09:00:00+06:00',
      });
    const subId = subRes.body.data._id as string;

    // Generate 2026-01
    await DueGenerationService.runForOrganization(new Types.ObjectId(orgAId), {
      upToMonthKey: '2026-01',
    });

    // Pause
    const pauseRes = await request(app)
      .post(`/api/v1/subscriptions/${subId}/pause`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({ reason: 'Travelling' });
    expect(pauseRes.status).toBe(200);
    expect(pauseRes.body.data.status).toBe(SubscriptionStatus.PAUSED);

    // Generating up to 2026-03 while paused generates 0 dues
    const pausedGen = await DueGenerationService.runForOrganization(
      new Types.ObjectId(orgAId),
      { upToMonthKey: '2026-03' }
    );
    expect(pausedGen.createdDuesCount).toBe(0);

    // Resume on 2026-04-10 -> nextEligibleMonthKey = 2026-05
    const resumeRes = await request(app)
      .post(`/api/v1/subscriptions/${subId}/resume`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({ resumeDate: '2026-04-10T10:00:00+06:00' });
    expect(resumeRes.status).toBe(200);
    expect(resumeRes.body.data.nextEligibleMonthKey).toBe('2026-05');

    // Generate up to 2026-05 -> only 2026-05 is created (2026-02..04 skipped)
    const resumeGen = await DueGenerationService.runForOrganization(
      new Types.ObjectId(orgAId),
      { upToMonthKey: '2026-05' }
    );
    expect(resumeGen.createdDuesCount).toBe(1);

    // Cancel -> preserves existing dues (2026-01 & 2026-05) and stops 2026-06
    const cancelRes = await request(app)
      .post(`/api/v1/subscriptions/${subId}/cancel`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({ reason: 'Donor requested cancellation' });
    expect(cancelRes.status).toBe(200);

    const postCancelGen = await DueGenerationService.runForOrganization(
      new Types.ObjectId(orgAId),
      { upToMonthKey: '2026-06' }
    );
    expect(postCancelGen.createdDuesCount).toBe(0);

    const dues = await MonthlyDueModel.find({ subscriptionId: subId })
      .sort({ monthKey: 1 })
      .lean();
    expect(dues.map((d) => d.monthKey)).toEqual(['2026-01', '2026-05']);
  });

  it('8-9: effective-dated amount changes preserve existing due snapshots and apply only to future ungenerated dues', async () => {
    const subRes = await request(app)
      .post('/api/v1/subscriptions')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({
        donorId: donorAId,
        monthlyAmountBdt: 500,
        startDate: '2026-01-01T09:00:00+06:00',
      });
    const subId = subRes.body.data._id as string;

    await DueGenerationService.runForOrganization(new Types.ObjectId(orgAId), {
      upToMonthKey: '2026-01',
    });

    const patchRes = await request(app)
      .patch(`/api/v1/subscriptions/${subId}`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({
        monthlyAmountBdt: 750,
        effectiveFromMonthKey: '2026-02',
        amountChangeReason: 'Annual increase',
      });
    expect(patchRes.status).toBe(200);

    await DueGenerationService.runForOrganization(new Types.ObjectId(orgAId), {
      upToMonthKey: '2026-02',
    });

    const dues = await MonthlyDueModel.find({ subscriptionId: subId })
      .sort({ monthKey: 1 })
      .lean();
    expect(dues).toHaveLength(2);
    expect(dues[0].originalAmountPaisa).toBe(50000); // 2026-01 unchanged
    expect(dues[1].originalAmountPaisa).toBe(75000); // 2026-02 new amount
  });

  it('10-11: duplicate and concurrent due-generation attempts do not create duplicate obligations', async () => {
    await request(app)
      .post('/api/v1/subscriptions')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({
        donorId: donorAId,
        monthlyAmountBdt: 500,
        startDate: '2026-01-01T09:00:00+06:00',
      });

    // Concurrent due generation with two distinct instance IDs
    const [r1, r2] = await Promise.all([
      DueGenerationService.runForOrganization(new Types.ObjectId(orgAId), {
        upToMonthKey: '2026-02',
        ownerInstanceId: 'instance-1',
      }),
      DueGenerationService.runForOrganization(new Types.ObjectId(orgAId), {
        upToMonthKey: '2026-02',
        ownerInstanceId: 'instance-2',
      }),
    ]);

    const acquiredCount = [r1, r2].filter((r) => r.acquired).length;
    expect(acquiredCount).toBe(1);

    // Second sequential run -> skippedExistingCount, no duplicates
    const r3 = await DueGenerationService.runForOrganization(
      new Types.ObjectId(orgAId),
      { upToMonthKey: '2026-02', ownerInstanceId: 'instance-1' }
    );
    expect(r3.createdDuesCount).toBe(0);

    const dues = await MonthlyDueModel.find({ orgId: orgAId }).lean();
    expect(dues).toHaveLength(2);
  });

  it('12-16, 19, 22: partial, multi-month, full, advance, excess payment + credit creation + idempotency + non-negative outstanding', async () => {
    const subRes = await request(app)
      .post('/api/v1/subscriptions')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({
        donorId: donorAId,
        monthlyAmountBdt: 500,
        startDate: '2026-01-01T09:00:00+06:00',
      });
    const subId = subRes.body.data._id as string;

    await DueGenerationService.runForOrganization(new Types.ObjectId(orgAId), {
      upToMonthKey: '2026-02',
    });

    // Partial payment: 300 BDT -> 2026-01 becomes PARTIAL (paid 300, remaining 200)
    const p1 = await request(app)
      .post('/api/v1/monthly-payments')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'mp-partial-001',
        donorId: donorAId,
        amountBdt: 300,
        paymentMethod: PaymentMethod.CASH,
      });
    expect(p1.status).toBe(201);
    expect(p1.body.data.receipt.receiptNumber).toMatch(/^RKM-CHT-MD-\d{4}-00001$/);

    // Idempotent replay with same key
    const p1Replay = await request(app)
      .post('/api/v1/monthly-payments')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'mp-partial-001',
        donorId: donorAId,
        amountBdt: 300,
        paymentMethod: PaymentMethod.CASH,
      });
    expect(p1Replay.status).toBe(200);
    expect(p1Replay.body.data.idempotentReplay).toBe(true);

    // Multi-month + Advance + Excess: pay 1500 BDT with 1 advance month (2026-03 = 500)
    // Remaining dues: 2026-01 (200) + 2026-02 (500) + advance 2026-03 (500) = 1200; excess = 300 BDT (30000 paisa)
    const p2 = await request(app)
      .post('/api/v1/monthly-payments')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'mp-multi-adv-excess-002',
        donorId: donorAId,
        subscriptionId: subId,
        amountBdt: 1500,
        paymentMethod: PaymentMethod.BKASH,
        transactionReference: 'TRX-BKASH-99',
        advanceMonthsCount: 1,
      });
    expect(p2.status).toBe(201);
    expect(p2.body.data.payment.excessCreditPaisa).toBe(30000);

    const duesAfter = await MonthlyDueModel.find({ orgId: orgAId })
      .sort({ monthKey: 1 })
      .lean();
    expect(duesAfter).toHaveLength(3);
    for (const d of duesAfter) {
      expect(d.status).toBe(MonthlyDueStatus.PAID);
      expect(d.remainingBalancePaisa).toBe(0);
    }

    const donorAfter = await DonorModel.findById(donorAId).lean();
    expect(donorAfter?.creditBalancePaisa).toBe(30000);

    const ledger = await DonorCreditLedgerModel.find({ donorId: donorAId }).lean();
    expect(ledger).toHaveLength(1);
    expect(ledger[0].entryType).toBe(CreditEntryType.CREDIT_ADDED);
    expect(ledger[0].amountPaisa).toBe(30000);
  });

  it('17-18: automatic/manual credit application and concurrent credit spending prevention', async () => {
    await request(app)
      .post('/api/v1/subscriptions')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({
        donorId: donorAId,
        monthlyAmountBdt: 500,
        startDate: '2026-01-01T09:00:00+06:00',
      });

    await DueGenerationService.runForOrganization(new Types.ObjectId(orgAId), {
      upToMonthKey: '2026-01',
    });

    // Pay 900 BDT -> 500 pays 2026-01, 400 BDT (40000 paisa) goes to credit
    await MonthlyPaymentService.recordPayment(
      new Types.ObjectId(orgAId),
      {
        idempotencyKey: 'seed-credit-001',
        donorId: donorAId,
        amountBdt: 900,
        paymentMethod: PaymentMethod.CASH,
        advanceMonthsCount: 0,
      },
      adminAId,
      'Admin A',
      OrgRole.ADMIN
    );

    // Generate 2026-02 (500 BDT due)
    await DueGenerationService.runForOrganization(new Types.ObjectId(orgAId), {
      upToMonthKey: '2026-02',
    });

    // Two concurrent credit applications trying to spend the same 40000 paisa credit
    const results = await Promise.allSettled([
      MonthlyPaymentService.applyDonorCredit(
        new Types.ObjectId(orgAId),
        { idempotencyKey: 'cc-1', donorId: donorAId },
        adminAId,
        OrgRole.ADMIN
      ),
      MonthlyPaymentService.applyDonorCredit(
        new Types.ObjectId(orgAId),
        { idempotencyKey: 'cc-2', donorId: donorAId },
        adminAId,
        OrgRole.ADMIN
      ),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const donor = await DonorModel.findById(donorAId).lean();
    expect(donor?.creditBalancePaisa).toBe(0);

    const febDue = await MonthlyDueModel.findOne({
      orgId: orgAId,
      monthKey: '2026-02',
    }).lean();
    expect(febDue?.paidAmountPaisa).toBe(40000);
    expect(febDue?.remainingBalancePaisa).toBe(10000);
  });

  it('20-21: blocks cross-organization access and rolls back transaction cleanly on failure', async () => {
    const subRes = await request(app)
      .post('/api/v1/subscriptions')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({
        donorId: donorAId,
        monthlyAmountBdt: 500,
        startDate: '2026-01-01T09:00:00+06:00',
      });
    const subId = subRes.body.data._id as string;

    // Cross-org access attempt by Admin B
    const crossRes = await request(app)
      .get(`/api/v1/subscriptions/${subId}`)
      .set('Authorization', `Bearer ${adminBToken}`)
      .set('x-organization-id', orgBId);
    expect(crossRes.status).toBe(404);

    await DueGenerationService.runForOrganization(new Types.ObjectId(orgAId), {
      upToMonthKey: '2026-01',
    });

    // Transaction rollback simulation
    await expect(
      MonthlyPaymentService.recordPayment(
        new Types.ObjectId(orgAId),
        {
          idempotencyKey: 'rollback-test-001',
          donorId: donorAId,
          amountBdt: 500,
          paymentMethod: PaymentMethod.CASH,
          advanceMonthsCount: 0,
        },
        adminAId,
        'Admin A',
        OrgRole.ADMIN,
        undefined,
        true
      )
    ).rejects.toThrow('SIMULATED_MONTHLY_PAYMENT_ROLLBACK');

    expect(await PaymentModel.countDocuments({ orgId: orgAId })).toBe(0);
    expect(await PaymentAllocationModel.countDocuments({ orgId: orgAId })).toBe(0);
    expect(await ReceiptModel.countDocuments({ orgId: orgAId })).toBe(0);
    expect(
      await AuditLogModel.countDocuments({ orgId: orgAId, entityType: 'Payment' })
    ).toBe(0);

    const janDue = await MonthlyDueModel.findOne({
      orgId: orgAId,
      monthKey: '2026-01',
    }).lean();
    expect(janDue?.status).toBe(MonthlyDueStatus.UNPAID);
    expect(janDue?.remainingBalancePaisa).toBe(50000);
  });

  it('Audit 1 & 4: rejects idempotency key reuse with different payload (409), handles concurrent duplicates, and safely allocates concurrent payments', async () => {
    await request(app)
      .post('/api/v1/subscriptions')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({
        donorId: donorAId,
        monthlyAmountBdt: 500,
        startDate: '2026-01-01T09:00:00+06:00',
      });

    await DueGenerationService.runForOrganization(new Types.ObjectId(orgAId), {
      upToMonthKey: '2026-02',
    });

    // Concurrent duplicate requests with identical idempotencyKey + payload
    const [dup1, dup2] = await Promise.all([
      request(app)
        .post('/api/v1/monthly-payments')
        .set('Authorization', `Bearer ${adminAToken}`)
        .set('x-organization-id', orgAId)
        .send({
          idempotencyKey: 'concurrent-dup-key-001',
          donorId: donorAId,
          amountBdt: 500,
          paymentMethod: PaymentMethod.CASH,
        }),
      request(app)
        .post('/api/v1/monthly-payments')
        .set('Authorization', `Bearer ${adminAToken}`)
        .set('x-organization-id', orgAId)
        .send({
          idempotencyKey: 'concurrent-dup-key-001',
          donorId: donorAId,
          amountBdt: 500,
          paymentMethod: PaymentMethod.CASH,
        }),
    ]);

    expect([dup1.status, dup2.status].sort()).toEqual([200, 201]);
    expect(await PaymentModel.countDocuments({ orgId: orgAId })).toBe(1);
    expect(await ReceiptModel.countDocuments({ orgId: orgAId })).toBe(1);

    // Same idempotencyKey with different payload -> HTTP 409
    const mismatchRes = await request(app)
      .post('/api/v1/monthly-payments')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'concurrent-dup-key-001',
        donorId: donorAId,
        amountBdt: 999,
        paymentMethod: PaymentMethod.CASH,
      });
    expect(mismatchRes.status).toBe(409);

    // Concurrent distinct payments against same donor's remaining due (2026-02 = 500 BDT)
    // One covers 2026-02 (500 BDT), the second goes to excess credit (500 BDT) -> no over-allocation, no negative balance
    const [cp1, cp2] = await Promise.all([
      request(app)
        .post('/api/v1/monthly-payments')
        .set('Authorization', `Bearer ${adminAToken}`)
        .set('x-organization-id', orgAId)
        .send({
          idempotencyKey: 'concurrent-pay-A',
          donorId: donorAId,
          amountBdt: 500,
          paymentMethod: PaymentMethod.BKASH,
        }),
      request(app)
        .post('/api/v1/monthly-payments')
        .set('Authorization', `Bearer ${adminAToken}`)
        .set('x-organization-id', orgAId)
        .send({
          idempotencyKey: 'concurrent-pay-B',
          donorId: donorAId,
          amountBdt: 500,
          paymentMethod: PaymentMethod.NAGAD,
        }),
    ]);
    expect(cp1.status).toBe(201);
    expect(cp2.status).toBe(201);

    const febDue = await MonthlyDueModel.findOne({
      orgId: orgAId,
      monthKey: '2026-02',
    }).lean();
    expect(febDue?.remainingBalancePaisa).toBe(0);
    expect(febDue?.paidAmountPaisa).toBe(50000);

    // Reconcile cached donor credit balance against immutable ledger
    const reconRes = await request(app)
      .get(`/api/v1/monthly-payments/credit/${donorAId}/reconcile`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId);
    expect(reconRes.status).toBe(200);
    expect(reconRes.body.data.isReconciled).toBe(true);
    expect(reconRes.body.data.discrepancyPaisa).toBe(0);
    expect(reconRes.body.data.cachedBalancePaisa).toBe(50000);
  });

  it('Audit 5: recovers expired job lock after simulated worker crash', async () => {
    await request(app)
      .post('/api/v1/subscriptions')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({
        donorId: donorAId,
        monthlyAmountBdt: 500,
        startDate: '2026-01-01T09:00:00+06:00',
      });

    // Simulate crashed worker leaving an expired lock
    await JobLockModel.create({
      lockKey: `DUE_GENERATION:${orgAId}`,
      ownerInstanceId: 'crashed-worker-99',
      lockedAt: new Date(Date.now() - 300_000),
      expiresAt: new Date(Date.now() - 60_000),
    });

    const recovered = await DueGenerationService.runForOrganization(
      new Types.ObjectId(orgAId),
      { upToMonthKey: '2026-01' }
    );
    expect(recovered.acquired).toBe(true);
    expect(recovered.createdDuesCount).toBe(1);
  });
});
