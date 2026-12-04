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
import { DonationHeadModel } from '../src/models/DonationHead.model';
import { DonorModel } from '../src/models/Donor.model';
import { IdempotencyRecordModel } from '../src/models/IdempotencyRecord.model';
import { JobExecutionLogModel } from '../src/models/JobExecutionLog.model';
import { JobLockModel } from '../src/models/JobLock.model';
import { ModeratorAssignmentModel } from '../src/models/ModeratorAssignment.model';
import { MonthlyDueModel } from '../src/models/MonthlyDue.model';
import { NotificationModel } from '../src/models/Notification.model';
import { OrganizationModel } from '../src/models/Organization.model';
import { OrganizationMembershipModel } from '../src/models/OrganizationMembership.model';
import { PaymentMethod, PaymentModel } from '../src/models/Payment.model';
import { PeriodLockModel } from '../src/models/PeriodLock.model';
import { PeriodLockGuardModel } from '../src/models/PeriodLockGuard.model';
import { ReceiptModel } from '../src/models/Receipt.model';
import { SettlementModel, SettlementStatus } from '../src/models/Settlement.model';
import { SubscriptionModel } from '../src/models/Subscription.model';
import { UserModel } from '../src/models/User.model';
import { DueGenerationService } from '../src/services/DueGenerationService';
import { NotificationService } from '../src/services/NotificationService';
import { SettlementService } from '../src/services/SettlementService';

describe('Phase 7: Reports, Dashboards, Notifications, WhatsApp & Settlements', () => {
  let replSet: MongoMemoryReplSet;
  const app = createApp();

  let devToken: string;
  let adminToken: string;
  let adminReauth: string;
  let modToken: string;
  let modId: string;
  let accToken: string;
  let adminBToken: string;
  let orgAId: string;
  let orgBId: string;
  let donorConsentId: string;
  let donorNoConsentId: string;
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
      ReceiptModel.deleteMany({}),
      SettlementModel.deleteMany({}),
      NotificationModel.deleteMany({}),
      JobLockModel.deleteMany({}),
      JobExecutionLogModel.deleteMany({}),
      ModeratorAssignmentModel.deleteMany({}),
      PeriodLockModel.deleteMany({}),
      PeriodLockGuardModel.deleteMany({}),
      IdempotencyRecordModel.deleteMany({}),
      CounterModel.deleteMany({}),
      AuditLogModel.deleteMany({}),
    ]);

    const passwordHash = await bcrypt.hash('Password123!', 10);
    const [dev, admin, mod, acc, adminB] = await UserModel.create([
      {
        name: 'Developer',
        email: 'dev@rkm.org',
        passwordHash,
        platformRole: PlatformRole.DEVELOPER,
        status: UserStatus.ACTIVE,
        preferredLanguage: 'bn',
      },
      {
        name: 'Admin A',
        email: 'admina@rkm.org',
        passwordHash,
        platformRole: PlatformRole.USER,
        status: UserStatus.ACTIVE,
        preferredLanguage: 'bn',
      },
      {
        name: 'Mod A',
        email: 'moda@rkm.org',
        passwordHash,
        platformRole: PlatformRole.USER,
        status: UserStatus.ACTIVE,
        preferredLanguage: 'bn',
      },
      {
        name: 'Acc A',
        email: 'acca@rkm.org',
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
        createdBy: dev._id,
      },
      {
        organizationCode: 'RKM-DHK',
        nameBn: 'রামকৃষ্ণ মিশন ঢাকা',
        nameEn: 'RKM Dhaka',
        status: OrgStatus.ACTIVE,
        createdBy: dev._id,
      },
    ]);
    orgAId = String(orgA._id);
    orgBId = String(orgB._id);
    modId = String(mod._id);

    await OrganizationMembershipModel.create([
      {
        orgId: orgA._id,
        userId: admin._id,
        role: OrgRole.ADMIN,
        permissions: ROLE_DEFAULT_PERMISSIONS[OrgRole.ADMIN],
        status: 'ACTIVE',
        createdBy: dev._id,
      },
      {
        orgId: orgA._id,
        userId: mod._id,
        role: OrgRole.MODERATOR,
        permissions: ROLE_DEFAULT_PERMISSIONS[OrgRole.MODERATOR],
        status: 'ACTIVE',
        createdBy: admin._id,
      },
      {
        orgId: orgA._id,
        userId: acc._id,
        role: OrgRole.ACCOUNTANT,
        permissions: ROLE_DEFAULT_PERMISSIONS[OrgRole.ACCOUNTANT],
        status: 'ACTIVE',
        createdBy: admin._id,
      },
      {
        orgId: orgB._id,
        userId: adminB._id,
        role: OrgRole.ADMIN,
        permissions: ROLE_DEFAULT_PERMISSIONS[OrgRole.ADMIN],
        status: 'ACTIVE',
        createdBy: dev._id,
      },
    ]);

    const [d1, d2] = await DonorModel.create([
      {
        orgId: orgA._id,
        donorCode: 'DNR-00001',
        name: 'Subrata Roy',
        normalizedName: 'subrata roy',
        phone: '01711223344',
        normalizedPhone: '01711223344',
        communicationConsent: true,
        createdBy: admin._id,
      },
      {
        orgId: orgA._id,
        donorCode: 'DNR-00002',
        name: 'Anirban Sen',
        normalizedName: 'anirban sen',
        phone: '01811223344',
        normalizedPhone: '01811223344',
        communicationConsent: false,
        createdBy: admin._id,
      },
    ]);
    donorConsentId = String(d1._id);
    donorNoConsentId = String(d2._id);

    const head = await DonationHeadModel.create({
      orgId: orgA._id,
      nameBn: 'দুর্গাপূজা',
      nameEn: 'Durga Puja',
      createdBy: admin._id,
    });
    headAId = String(head._id);

    devToken = (
      await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'dev@rkm.org', password: 'Password123!' })
    ).body.data.accessToken;
    adminToken = (
      await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'admina@rkm.org', password: 'Password123!' })
    ).body.data.accessToken;
    modToken = (
      await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'moda@rkm.org', password: 'Password123!' })
    ).body.data.accessToken;
    accToken = (
      await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'acca@rkm.org', password: 'Password123!' })
    ).body.data.accessToken;
    adminBToken = (
      await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'adminb@rkm.org', password: 'Password123!' })
    ).body.data.accessToken;
    adminReauth = (
      await request(app)
        .post('/api/v1/auth/reauth')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ password: 'Password123!' })
    ).body.data.reauthToken;

    await ModeratorAssignmentModel.create({
      orgId: orgA._id,
      moderatorUserId: mod._id,
      scopeType: 'ALL',
      areas: [],
      donorIds: [],
      isActive: true,
      assignedBy: admin._id,
      assignedAt: new Date(),
    });
  });

  it('1. Settlements: computes discrepancy, prevents duplicate/concurrent claims, enforces RBAC & immutability, and releases on reject', async () => {
    const now = new Date();
    const start = new Date(now.getTime() - 86_400_000);
    const end = new Date(now.getTime() + 86_400_000);

    // Moderator collects 500 BDT Cash and 300 BDT bKash (bKash excluded from cash handover)
    await request(app)
      .post('/api/v1/occasional-donations')
      .set('Authorization', `Bearer ${modToken}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'stl-cash-001',
        donorId: donorConsentId,
        donationHeadId: headAId,
        amountBdt: 500,
        paymentMethod: PaymentMethod.CASH,
      });

    await request(app)
      .post('/api/v1/occasional-donations')
      .set('Authorization', `Bearer ${modToken}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'stl-bkash-001',
        donorId: donorConsentId,
        donationHeadId: headAId,
        amountBdt: 300,
        paymentMethod: PaymentMethod.BKASH,
      });

    // Concurrent settlement submissions for same collector & period -> only 1 succeeds
    const [s1, s2] = await Promise.all([
      request(app)
        .post('/api/v1/settlements')
        .set('Authorization', `Bearer ${modToken}`)
        .set('x-organization-id', orgAId)
        .send({
          idempotencyKey: 'stl-sub-A',
          periodStart: start.toISOString(),
          periodEnd: end.toISOString(),
          handedOverAmountBdt: 450,
          receiverName: 'Swami Adhyaksha',
          notes: '50 BDT short',
        }),
      request(app)
        .post('/api/v1/settlements')
        .set('Authorization', `Bearer ${modToken}`)
        .set('x-organization-id', orgAId)
        .send({
          idempotencyKey: 'stl-sub-B',
          periodStart: start.toISOString(),
          periodEnd: end.toISOString(),
          handedOverAmountBdt: 450,
          receiverName: 'Swami Adhyaksha',
        }),
    ]);

    expect([s1.status, s2.status].sort()).toEqual([201, 409]);
    const createdStl = (s1.status === 201 ? s1 : s2).body.data.settlement;
    expect(createdStl.recordedTotalPaisa).toBe(50000);
    expect(createdStl.handedOverAmountPaisa).toBe(45000);
    expect(createdStl.discrepancyPaisa).toBe(-5000);
    const stlId = createdStl._id as string;

    // Moderator blocked from approving (403)
    const modApprove = await request(app)
      .post(`/api/v1/settlements/${stlId}/approve`)
      .set('Authorization', `Bearer ${modToken}`)
      .set('x-organization-id', orgAId)
      .send({ idempotencyKey: 'stl-mod-app', reason: 'Self approve' });
    expect(modApprove.status).toBe(403);

    // Reject releases claimed payments
    const rejectRes = await request(app)
      .post(`/api/v1/settlements/${stlId}/reject`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-organization-id', orgAId)
      .send({ idempotencyKey: 'stl-rej-1', reason: 'Recount cash' });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.data.status).toBe(SettlementStatus.REJECTED);

    // Re-submit full 500 BDT and approve
    const resubRes = await request(app)
      .post('/api/v1/settlements')
      .set('Authorization', `Bearer ${modToken}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'stl-sub-C',
        periodStart: start.toISOString(),
        periodEnd: end.toISOString(),
        handedOverAmountBdt: 500,
        receiverName: 'Swami Adhyaksha',
      });
    expect(resubRes.status).toBe(201);
    expect(resubRes.body.data.settlement.discrepancyPaisa).toBe(0);
    const stl2Id = resubRes.body.data.settlement._id as string;

    const appRes = await request(app)
      .post(`/api/v1/settlements/${stl2Id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-organization-id', orgAId)
      .send({ idempotencyKey: 'stl-app-2', reason: 'Verified' });
    expect(appRes.status).toBe(200);
    expect(appRes.body.data.status).toBe(SettlementStatus.APPROVED);

    // Approved settlement cannot be silently modified/rejected
    const reReject = await request(app)
      .post(`/api/v1/settlements/${stl2Id}/reject`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-organization-id', orgAId)
      .send({ idempotencyKey: 'stl-rej-after-app', reason: 'Late edit' });
    expect(reReject.status).toBe(409);
  });

  it('2. Notifications & Reminder Jobs: idempotent DB-locked reminder generation, unread counts, and mark-read', async () => {
    await request(app)
      .post('/api/v1/subscriptions')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-organization-id', orgAId)
      .send({
        donorId: donorConsentId,
        monthlyAmountBdt: 500,
        startDate: '2026-01-01T09:00:00+06:00',
      });

    await DueGenerationService.runForOrganization(new Types.ObjectId(orgAId), {
      upToMonthKey: '2026-01',
    });

    // Concurrent reminder job invocations -> only 1 acquires lock
    const [j1, j2] = await Promise.all([
      NotificationService.runDueReminderJobForOrg(new Types.ObjectId(orgAId), {
        ownerInstanceId: 'rem-inst-1',
      }),
      NotificationService.runDueReminderJobForOrg(new Types.ObjectId(orgAId), {
        ownerInstanceId: 'rem-inst-2',
      }),
    ]);
    expect([j1, j2].filter((j) => j.acquired)).toHaveLength(1);

    // Re-running is idempotent (0 new notifications)
    const j3 = await NotificationService.runDueReminderJobForOrg(
      new Types.ObjectId(orgAId)
    );
    expect(j3.createdNotificationsCount).toBe(0);

    const listRes = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-organization-id', orgAId);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.unreadCount).toBe(1);
    const notifId = listRes.body.data.items[0]._id as string;

    const readRes = await request(app)
      .post(`/api/v1/notifications/${notifId}/read`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-organization-id', orgAId);
    expect(readRes.status).toBe(200);
    expect(readRes.body.data.isRead).toBe(true);
  });

  it('3. WhatsApp Click-to-Chat: generates Bengali/English wa.me URL and enforces donor consent', async () => {
    const okRes = await request(app)
      .post('/api/v1/whatsapp/prepare')
      .set('Authorization', `Bearer ${modToken}`)
      .set('x-organization-id', orgAId)
      .send({ donorId: donorConsentId, lang: 'bn' });
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.whatsappUrl).toMatch(/^https:\/\/wa\.me\/8801711223344\?text=/);
    expect(okRes.body.data.manualSendOnly).toBe(true);

    // Donor without consent -> 409 CONSENT_REQUIRED
    const blockedRes = await request(app)
      .post('/api/v1/whatsapp/prepare')
      .set('Authorization', `Bearer ${modToken}`)
      .set('x-organization-id', orgAId)
      .send({ donorId: donorNoConsentId, lang: 'en' });
    expect(blockedRes.status).toBe(409);
  });

  it('4. Dashboards, Reports & Dynamic Exports (CSV, Excel, Bengali PDF) + Tenant Isolation', async () => {
    await request(app)
      .post('/api/v1/occasional-donations')
      .set('Authorization', `Bearer ${modToken}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'rpt-occ-001',
        donorId: donorConsentId,
        donationHeadId: headAId,
        amountBdt: 750,
        paymentMethod: PaymentMethod.CASH,
      });

    // Org dashboard (Admin & Moderator scoped)
    const adminDash = await request(app)
      .get('/api/v1/dashboards/org')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-organization-id', orgAId);
    expect(adminDash.status).toBe(200);
    expect(adminDash.body.data.totalCollectedPaisa).toBe(75000);

    // Developer dashboard (platform stats only; Developer blocked from org financial reports)
    const devDash = await request(app)
      .get('/api/v1/dashboards/developer')
      .set('Authorization', `Bearer ${devToken}`);
    expect(devDash.status).toBe(200);
    expect(devDash.body.data.activeOrganizations).toBe(2);

    const devOrgDenied = await request(app)
      .get('/api/v1/reports?reportType=COLLECTIONS')
      .set('Authorization', `Bearer ${devToken}`)
      .set('x-organization-id', orgAId);
    expect(devOrgDenied.status).toBe(403);

    // Cross-org Admin B blocked from Org A reports
    const crossRpt = await request(app)
      .get('/api/v1/reports?reportType=COLLECTIONS')
      .set('Authorization', `Bearer ${adminBToken}`)
      .set('x-organization-id', orgAId);
    expect(crossRpt.status).toBe(403);

    // Accountant authorized for JSON, CSV, XLSX, and PDF exports
    const jsonRpt = await request(app)
      .get('/api/v1/reports?reportType=COLLECTIONS&periodType=MONTHLY&format=json')
      .set('Authorization', `Bearer ${accToken}`)
      .set('x-organization-id', orgAId);
    expect(jsonRpt.status).toBe(200);
    expect(jsonRpt.body.data.totalAmountPaisa).toBe(75000);

    const csvRes = await request(app)
      .get('/api/v1/reports?reportType=COLLECTIONS&format=csv')
      .set('Authorization', `Bearer ${accToken}`)
      .set('x-organization-id', orgAId);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');

    const xlsxRes = await request(app)
      .get('/api/v1/reports?reportType=COLLECTIONS&format=xlsx')
      .set('Authorization', `Bearer ${accToken}`)
      .set('x-organization-id', orgAId);
    expect(xlsxRes.status).toBe(200);
    expect(xlsxRes.headers['content-type']).toContain('spreadsheetml');

    const pdfRes = await request(app)
      .get('/api/v1/reports?reportType=COLLECTIONS&format=pdf&lang=bn')
      .set('Authorization', `Bearer ${accToken}`)
      .set('x-organization-id', orgAId);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(Buffer.from(pdfRes.body).toString('ascii', 0, 5)).toBe('%PDF-');

    // Invalid custom date range (startDate > endDate) -> 400
    const badRange = await request(app)
      .get(
        '/api/v1/reports?reportType=COLLECTIONS&periodType=CUSTOM&startDate=2026-12-10&endDate=2026-12-01'
      )
      .set('Authorization', `Bearer ${accToken}`)
      .set('x-organization-id', orgAId);
    expect(badRange.status).toBe(400);
  });

  it('5. Audit: enforces settlement idempotency (200/409), blocks reversal of settled payments (409), rolls back cleanly, and isolates cross-org & notifications', async () => {
    const now = new Date();
    const start = new Date(now.getTime() - 86_400_000);
    const end = new Date(now.getTime() + 86_400_000);

    const payRes = await request(app)
      .post('/api/v1/occasional-donations')
      .set('Authorization', `Bearer ${modToken}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'stl-audit-cash-1',
        donorId: donorConsentId,
        donationHeadId: headAId,
        amountBdt: 600,
        paymentMethod: PaymentMethod.CASH,
      });
    const paymentId = payRes.body.data.payment._id as string;

    // Transaction rollback simulation on settlement submit
    await expect(
      SettlementService.submit(
        new Types.ObjectId(orgAId),
        {
          idempotencyKey: 'stl-rollback-1',
          periodStart: start,
          periodEnd: end,
          handedOverAmountBdt: 600,
          receiverName: 'Swami Adhyaksha',
        },
        modId,
        OrgRole.MODERATOR,
        undefined,
        true
      )
    ).rejects.toThrow('SIMULATED_SETTLEMENT_ROLLBACK');

    expect(await SettlementModel.countDocuments({ orgId: orgAId })).toBe(0);
    expect(
      await AuditLogModel.countDocuments({
        orgId: orgAId,
        entityType: 'Settlement',
      })
    ).toBe(0);
    expect((await PaymentModel.findById(paymentId).lean())?.settlementId).toBeNull();

    // Valid settlement submit -> replay (200) -> payload mismatch (409)
    const sub1 = await request(app)
      .post('/api/v1/settlements')
      .set('Authorization', `Bearer ${modToken}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'stl-idem-1',
        periodStart: start.toISOString(),
        periodEnd: end.toISOString(),
        handedOverAmountBdt: 600,
        receiverName: 'Swami Adhyaksha',
      });
    expect(sub1.status).toBe(201);
    const stlId = sub1.body.data.settlement._id as string;

    const subReplay = await request(app)
      .post('/api/v1/settlements')
      .set('Authorization', `Bearer ${modToken}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'stl-idem-1',
        periodStart: start.toISOString(),
        periodEnd: end.toISOString(),
        handedOverAmountBdt: 600,
        receiverName: 'Swami Adhyaksha',
      });
    expect(subReplay.status).toBe(200);
    expect(subReplay.body.data.idempotentReplay).toBe(true);

    const subMismatch = await request(app)
      .post('/api/v1/settlements')
      .set('Authorization', `Bearer ${modToken}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'stl-idem-1',
        periodStart: start.toISOString(),
        periodEnd: end.toISOString(),
        handedOverAmountBdt: 500,
        receiverName: 'Swami Adhyaksha',
      });
    expect(subMismatch.status).toBe(409);

    // Cross-org Admin B cannot approve Org A settlement -> 404
    const crossApp = await request(app)
      .post(`/api/v1/settlements/${stlId}/approve`)
      .set('Authorization', `Bearer ${adminBToken}`)
      .set('x-organization-id', orgBId)
      .send({ idempotencyKey: 'stl-cross-app', reason: 'Cross org' });
    expect(crossApp.status).toBe(404);

    // Approve settlement + idempotent replay
    const app1 = await request(app)
      .post(`/api/v1/settlements/${stlId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-organization-id', orgAId)
      .send({ idempotencyKey: 'stl-app-idem', reason: 'Cash verified' });
    expect(app1.status).toBe(200);

    const appReplay = await request(app)
      .post(`/api/v1/settlements/${stlId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-organization-id', orgAId)
      .send({ idempotencyKey: 'stl-app-idem', reason: 'Cash verified' });
    expect(appReplay.status).toBe(200);
    expect(appReplay.body.data.idempotentReplay).toBe(true);

    // Reversal of payment in APPROVED settlement -> blocked with 409 SETTLEMENT_LOCKED
    const revSettled = await request(app)
      .post(`/api/v1/financial-controls/reversals/${paymentId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-reauth-token', adminReauth)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'rev-settled-pay-1',
        reason: 'Attempt reverse after settlement',
      });
    expect(revSettled.status).toBe(409);

    // Moderator blocked from POST /notifications/run-reminders (403)
    const modRunRem = await request(app)
      .post('/api/v1/notifications/run-reminders')
      .set('Authorization', `Bearer ${modToken}`)
      .set('x-organization-id', orgAId);
    expect(modRunRem.status).toBe(403);
  });
});
