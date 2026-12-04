process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/rkm_dts_test';
process.env.JWT_ACCESS_SECRET = 'test_access_secret_at_least_32_characters_long';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_at_least_32_characters_long';

import bcrypt from 'bcryptjs';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app';
import { OrgRole, OrgStatus, PlatformRole, UserStatus } from '../src/constants/roles';
import { AuditLogModel } from '../src/models/AuditLog.model';
import { CampaignModel } from '../src/models/Campaign.model';
import { CounterModel } from '../src/models/Counter.model';
import { DonationHeadModel } from '../src/models/DonationHead.model';
import { DonorModel } from '../src/models/Donor.model';
import { OrganizationModel } from '../src/models/Organization.model';
import { OrganizationMembershipModel } from '../src/models/OrganizationMembership.model';
import { PaymentMethod, PaymentModel } from '../src/models/Payment.model';
import { PeriodLockModel, PeriodLockStatus } from '../src/models/PeriodLock.model';
import { ReceiptModel } from '../src/models/Receipt.model';
import { UserModel } from '../src/models/User.model';
import { OccasionalDonationService } from '../src/services/OccasionalDonationService';
import { paisaToBengaliWords } from '../src/utils/bengaliWords';

describe('Phase 4: Occasional Donations, Receipts, Transactions & PDF', () => {
  let replSet: MongoMemoryReplSet;
  const app = createApp();

  let adminAToken: string;
  let adminAId: string;
  let modAToken: string;
  let orgAId: string;
  let orgBId: string;
  let headId: string;
  let campaignId: string;
  let donorId: string;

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
      CampaignModel.deleteMany({}),
      PaymentModel.deleteMany({}),
      ReceiptModel.deleteMany({}),
      PeriodLockModel.deleteMany({}),
      CounterModel.deleteMany({}),
      AuditLogModel.deleteMany({}),
    ]);

    const devHash = await bcrypt.hash('DevPass123!', 10);
    await UserModel.create({
      name: 'Dev',
      email: 'dev@rkm.org',
      passwordHash: devHash,
      platformRole: PlatformRole.DEVELOPER,
      status: UserStatus.ACTIVE,
    });
    const devLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'dev@rkm.org',
      password: 'DevPass123!',
    });
    const devToken = devLogin.body.data.accessToken as string;

    const orgARes = await request(app)
      .post('/api/v1/developer/organizations')
      .set('Authorization', `Bearer ${devToken}`)
      .send({
        organizationCode: 'RKM-CHT',
        nameBn: 'রামকৃষ্ণ মিশন চট্টগ্রাম',
        nameEn: 'Ramakrishna Mission Chattogram',
        status: OrgStatus.ACTIVE,
        initialAdmin: {
          name: 'Admin A',
          email: 'admina@rkm.org',
          password: 'Password123!',
        },
      });
    orgAId = orgARes.body.data.organization._id as string;
    adminAId = orgARes.body.data.initialAdmin.userId as string;

    const orgBRes = await request(app)
      .post('/api/v1/developer/organizations')
      .set('Authorization', `Bearer ${devToken}`)
      .send({
        organizationCode: 'RKM-DHK',
        nameBn: 'রামকৃষ্ণ মিশন ঢাকা',
        nameEn: 'Ramakrishna Mission Dhaka',
        status: OrgStatus.ACTIVE,
        initialAdmin: {
          name: 'Admin B',
          email: 'adminb@rkm.org',
          password: 'Password123!',
        },
      });
    orgBId = orgBRes.body.data.organization._id as string;

    const adminLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'admina@rkm.org',
      password: 'Password123!',
    });
    adminAToken = adminLogin.body.data.accessToken as string;

    await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({
        name: 'Moderator A',
        email: 'moda@rkm.org',
        password: 'Password123!',
        role: OrgRole.MODERATOR,
      });

    const modLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'moda@rkm.org',
      password: 'Password123!',
    });
    modAToken = modLogin.body.data.accessToken as string;

    const modUserId = modLogin.body.data.user.id as string;
    await request(app)
      .post('/api/v1/assignments')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({ moderatorUserId: modUserId, scopeType: 'ALL' });

    const headRes = await request(app)
      .post('/api/v1/donation-heads')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({
        nameBn: 'দুর্গাপূজা',
        nameEn: 'Durga Puja',
      });
    headId = headRes.body.data.head._id as string;

    const campRes = await request(app)
      .post('/api/v1/campaigns')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({
        nameBn: 'দুর্গাপূজা ২০২৬',
        nameEn: 'Durga Puja 2026',
        donationHeadId: headId,
        startDate: '2026-09-01',
        targetAmountBdt: '500000',
      });
    campaignId = campRes.body.data.campaign._id as string;

    const donorRes = await request(app)
      .post('/api/v1/donors')
      .set('Authorization', `Bearer ${modAToken}`)
      .set('x-organization-id', orgAId)
      .send({
        name: 'Subrata Roy',
        phone: '01711223344',
      });
    donorId = donorRes.body.data.donor._id as string;
  });

  it('converts paisa to Bengali words accurately', () => {
    expect(paisaToBengaliWords(50000)).toBe('পাঁচ শত টাকা মাত্র');
    expect(paisaToBengaliWords(125000)).toBe('এক হাজার দুই শত পঞ্চাশ টাকা মাত্র');
  });

  it('records occasional donation, sets cash/non-cash, enforces idempotency, and updates donor history', async () => {
    const payload = {
      donorId,
      donationHeadId: headId,
      campaignId,
      amountBdt: '1500.50',
      paymentMethod: PaymentMethod.BKASH,
      transactionReference: 'TRX-BKASH-9988',
      idempotencyKey: 'idem-key-donation-001',
    };

    const res1 = await request(app)
      .post('/api/v1/occasional-donations')
      .set('Authorization', `Bearer ${modAToken}`)
      .set('x-organization-id', orgAId)
      .send(payload);

    expect(res1.status).toBe(201);
    expect(res1.body.data.payment.amountPaisa).toBe(150050);
    expect(res1.body.data.payment.isCash).toBe(false);
    expect(res1.body.data.receipt.receiptNumber).toMatch(/^RKM-CHT-OD-\d{4}-00001$/);
    expect(res1.body.data.idempotentReplay).toBe(false);

    // Donor now has financial history
    const updatedDonor = await DonorModel.findById(donorId).lean();
    expect(updatedDonor?.hasFinancialHistory).toBe(true);

    // Duplicate submission with same idempotencyKey returns replay without new receipt
    const res2 = await request(app)
      .post('/api/v1/occasional-donations')
      .set('Authorization', `Bearer ${modAToken}`)
      .set('x-organization-id', orgAId)
      .send(payload);

    expect(res2.status).toBe(200);
    expect(res2.body.data.idempotentReplay).toBe(true);
    expect(res2.body.data.receipt.receiptNumber).toBe(
      res1.body.data.receipt.receiptNumber
    );
  });

  it('supports anonymous/walk-in donations without a donor profile', async () => {
    const res = await request(app)
      .post('/api/v1/occasional-donations')
      .set('Authorization', `Bearer ${modAToken}`)
      .set('x-organization-id', orgAId)
      .send({
        isAnonymous: true,
        walkInDonorName: 'Walk-in Devotee',
        donationHeadId: headId,
        amountBdt: '500',
        paymentMethod: PaymentMethod.CASH,
        idempotencyKey: 'idem-key-walkin-001',
      });

    expect(res.status).toBe(201);
    expect(res.body.data.payment.isCash).toBe(true);
    expect(res.body.data.payment.isAnonymous).toBe(true);
    expect(res.body.data.receipt.donorSnapshot.isAnonymous).toBe(true);
  });

  it('generates unique sequential receipt numbers under concurrent requests', async () => {
    const requests = Array.from({ length: 5 }, (_, idx) =>
      request(app)
        .post('/api/v1/occasional-donations')
        .set('Authorization', `Bearer ${modAToken}`)
        .set('x-organization-id', orgAId)
        .send({
          isAnonymous: true,
          donationHeadId: headId,
          amountBdt: '100',
          paymentMethod: PaymentMethod.CASH,
          idempotencyKey: `concurrent-idem-${idx + 1}`,
        })
    );

    const responses = await Promise.all(requests);
    const receiptNumbers = responses.map(
      (r) => r.body.data.receipt.receiptNumber as string
    );
    expect(new Set(receiptNumbers).size).toBe(5);
  });

  it('preserves immutable receipt snapshots, supports duplicate-copy reprint, and renders Bengali A5/Thermal PDFs', async () => {
    const res = await request(app)
      .post('/api/v1/occasional-donations')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({
        donorId,
        donationHeadId: headId,
        amountBdt: '1000',
        paymentMethod: PaymentMethod.CASH,
        idempotencyKey: 'idem-pdf-001',
      });

    const receiptId = res.body.data.receipt._id as string;

    // Update organization name AFTER receipt is issued
    await request(app)
      .patch('/api/v1/organizations/current')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({ nameEn: 'Updated Org Name' });

    // Receipt snapshot remains immutable
    const receiptRes = await request(app)
      .get(`/api/v1/receipts/${receiptId}`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId);
    expect(receiptRes.body.data.receipt.organizationSnapshot.nameEn).toBe(
      'Ramakrishna Mission Chattogram'
    );

    // Reprint marks Duplicate Copy
    const reprintRes = await request(app)
      .post(`/api/v1/receipts/${receiptId}/reprint`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId);
    expect(reprintRes.status).toBe(200);
    expect(reprintRes.body.data.isDuplicateCopy).toBe(true);
    expect(reprintRes.body.data.receipt.reprintCount).toBe(1);

    // Generate A5 Bengali PDF & Thermal English PDF
    const a5Pdf = await request(app)
      .get(`/api/v1/receipts/${receiptId}/pdf?format=a5&lang=bn`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId);
    expect(a5Pdf.status).toBe(200);
    expect(a5Pdf.headers['content-type']).toContain('application/pdf');
    expect(Buffer.from(a5Pdf.body).subarray(0, 5).toString()).toBe('%PDF-');

    const thermalPdf = await request(app)
      .get(`/api/v1/receipts/${receiptId}/pdf?format=thermal&lang=en`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId);
    expect(thermalPdf.status).toBe(200);
    expect(Buffer.from(thermalPdf.body).subarray(0, 5).toString()).toBe('%PDF-');

    // Cross-org isolation: cannot access receipt from Org B
    const crossOrgReceipt = await request(app)
      .get(`/api/v1/receipts/${receiptId}`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgBId);
    expect(crossOrgReceipt.status).toBe(403);
  });

  it('rolls back MongoDB transaction cleanly on failed finalization and enforces period locks', async () => {
    await expect(
      OccasionalDonationService.create(
        new mongoose.Types.ObjectId(orgAId),
        {
          isAnonymous: true,
          donationHeadId: headId,
          amountBdt: '500',
          paymentMethod: PaymentMethod.CASH,
          idempotencyKey: 'idem-rollback-001',
        },
        adminAId,
        'Admin A',
        OrgRole.ADMIN,
        undefined,
        true // simulatePostReceiptFailure
      )
    ).rejects.toThrow(/Simulated transaction failure/);

    // Zero payment or receipt persisted after rollback
    const paymentCount = await PaymentModel.countDocuments({
      idempotencyKey: 'idem-rollback-001',
    });
    const receiptCount = await ReceiptModel.countDocuments({});
    expect(paymentCount).toBe(0);
    expect(receiptCount).toBe(0);

    // Closed period lock blocks backdated donation
    await PeriodLockModel.create({
      orgId: new mongoose.Types.ObjectId(orgAId),
      periodStart: new Date('2026-01-01T00:00:00Z'),
      periodEnd: new Date('2026-01-31T23:59:59Z'),
      status: PeriodLockStatus.CLOSED,
    });

    const lockedRes = await request(app)
      .post('/api/v1/occasional-donations')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({
        isAnonymous: true,
        donationHeadId: headId,
        transactionDate: '2026-01-15T10:00:00Z',
        amountBdt: '500',
        paymentMethod: PaymentMethod.CASH,
        idempotencyKey: 'idem-locked-001',
      });
    expect(lockedRes.status).toBe(423);
    expect(lockedRes.body.code).toBe('PERIOD_LOCKED');
  });
});
