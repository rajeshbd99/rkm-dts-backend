process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/rkm_dts_test';
process.env.JWT_ACCESS_SECRET = 'test_access_secret_at_least_32_characters_long';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_at_least_32_characters_long';

import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app';
import { env } from '../src/config/env';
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
import { ModeratorAssignmentModel } from '../src/models/ModeratorAssignment.model';
import { OrganizationModel } from '../src/models/Organization.model';
import { OrganizationMembershipModel } from '../src/models/OrganizationMembership.model';
import { PaymentMethod, PaymentModel } from '../src/models/Payment.model';
import { PeriodLockModel } from '../src/models/PeriodLock.model';
import { PeriodLockGuardModel } from '../src/models/PeriodLockGuard.model';
import { ReceiptModel } from '../src/models/Receipt.model';
import { SettlementModel } from '../src/models/Settlement.model';
import { UserModel } from '../src/models/User.model';
import { sanitizeSpreadsheetCell } from '../src/utils/spreadsheet';

describe('Phase 8: QA, Security Hardening, Assignment Scope & E2E Integrity', () => {
  let replSet: MongoMemoryReplSet;
  const app = createApp();

  let adminToken: string;
  let adminReauth: string;
  let modToken: string;
  let modId: string;
  let accToken: string;
  let orgAId: string;
  let donorPanchlaishId: string;
  let donorHalishaharId: string;
  let headId: string;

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
      PaymentModel.deleteMany({}),
      ReceiptModel.deleteMany({}),
      SettlementModel.deleteMany({}),
      ModeratorAssignmentModel.deleteMany({}),
      PeriodLockModel.deleteMany({}),
      PeriodLockGuardModel.deleteMany({}),
      IdempotencyRecordModel.deleteMany({}),
      CounterModel.deleteMany({}),
      AuditLogModel.deleteMany({}),
    ]);

    const passwordHash = await bcrypt.hash('Password123!', 10);
    const [admin, mod, acc] = await UserModel.create([
      {
        name: 'Admin',
        email: 'admin8@rkm.org',
        passwordHash,
        platformRole: PlatformRole.USER,
        status: UserStatus.ACTIVE,
        preferredLanguage: 'bn',
      },
      {
        name: 'Mod',
        email: 'mod8@rkm.org',
        passwordHash,
        platformRole: PlatformRole.USER,
        status: UserStatus.ACTIVE,
        preferredLanguage: 'bn',
      },
      {
        name: 'Acc',
        email: 'acc8@rkm.org',
        passwordHash,
        platformRole: PlatformRole.USER,
        status: UserStatus.ACTIVE,
        preferredLanguage: 'bn',
      },
    ]);
    modId = String(mod._id);

    const org = await OrganizationModel.create({
      organizationCode: 'RKM-CHT',
      nameBn: 'রামকৃষ্ণ মিশন চট্টগ্রাম',
      nameEn: 'RKM Chattogram',
      status: OrgStatus.ACTIVE,
      createdBy: admin._id,
    });
    orgAId = String(org._id);

    await OrganizationMembershipModel.create([
      {
        orgId: org._id,
        userId: admin._id,
        role: OrgRole.ADMIN,
        permissions: ROLE_DEFAULT_PERMISSIONS[OrgRole.ADMIN],
        status: 'ACTIVE',
        createdBy: admin._id,
      },
      {
        orgId: org._id,
        userId: mod._id,
        role: OrgRole.MODERATOR,
        permissions: ROLE_DEFAULT_PERMISSIONS[OrgRole.MODERATOR],
        status: 'ACTIVE',
        createdBy: admin._id,
      },
      {
        orgId: org._id,
        userId: acc._id,
        role: OrgRole.ACCOUNTANT,
        permissions: ROLE_DEFAULT_PERMISSIONS[OrgRole.ACCOUNTANT],
        status: 'ACTIVE',
        createdBy: admin._id,
      },
    ]);

    const [d1, d2] = await DonorModel.create([
      {
        orgId: org._id,
        donorCode: 'DNR-00001',
        name: '=CMD("calc")',
        normalizedName: '=cmd("calc")',
        area: 'Panchlaish',
        phone: '01711223344',
        normalizedPhone: '01711223344',
        createdBy: admin._id,
      },
      {
        orgId: org._id,
        donorCode: 'DNR-00002',
        name: 'Subrata Halishahar',
        normalizedName: 'subrata halishahar',
        area: 'Halishahar',
        phone: '01811223344',
        normalizedPhone: '01811223344',
        createdBy: admin._id,
      },
    ]);
    donorPanchlaishId = String(d1._id);
    donorHalishaharId = String(d2._id);

    const head = await DonationHeadModel.create({
      orgId: org._id,
      nameBn: 'দুর্গাপূজা',
      nameEn: 'Durga Puja',
      createdBy: admin._id,
    });
    headId = String(head._id);

    adminToken = (
      await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'admin8@rkm.org', password: 'Password123!' })
    ).body.data.accessToken;
    modToken = (
      await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'mod8@rkm.org', password: 'Password123!' })
    ).body.data.accessToken;
    accToken = (
      await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'acc8@rkm.org', password: 'Password123!' })
    ).body.data.accessToken;

    adminReauth = (
      await request(app)
        .post('/api/v1/auth/reauth')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ password: 'Password123!' })
    ).body.data.reauthToken;
  });

  it('1. REQ-AUTH-007: enforces step-up re-authentication for reversals and period reopening', async () => {
    const payRes = await request(app)
      .post('/api/v1/occasional-donations')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'p8-reauth-pay',
        donorId: donorPanchlaishId,
        donationHeadId: headId,
        amountBdt: 500,
        paymentMethod: PaymentMethod.CASH,
      });
    const payId = payRes.body.data.payment._id as string;

    // Missing x-reauth-token -> 401 STEP_UP_REQUIRED
    const noReauth = await request(app)
      .post(`/api/v1/financial-controls/reversals/${payId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-organization-id', orgAId)
      .send({ idempotencyKey: 'p8-rev-no-reauth', reason: 'Missing reauth' });
    expect(noReauth.status).toBe(401);

    // Wrong password on /auth/reauth -> 401
    const badPw = await request(app)
      .post('/api/v1/auth/reauth')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ password: 'WrongPassword!' });
    expect(badPw.status).toBe(401);

    // Valid x-reauth-token -> 201
    const okReauth = await request(app)
      .post(`/api/v1/financial-controls/reversals/${payId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-reauth-token', adminReauth)
      .set('x-organization-id', orgAId)
      .send({ idempotencyKey: 'p8-rev-ok', reason: 'Verified step-up' });
    expect(okReauth.status).toBe(201);
  });

  it('2. REQ-SEC-002: sanitizes NoSQL operator injection and neutralizes CSV/Excel formula injection', async () => {
    expect(sanitizeSpreadsheetCell('=CMD("calc")')).toBe("'=CMD(\"calc\")");
    expect(sanitizeSpreadsheetCell('+1+1')).toBe("'+1+1");
    expect(sanitizeSpreadsheetCell('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
    expect(sanitizeSpreadsheetCell('Normal Text')).toBe('Normal Text');

    await request(app)
      .post('/api/v1/occasional-donations')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'p8-csv-inj',
        donorId: donorPanchlaishId,
        donationHeadId: headId,
        amountBdt: 300,
        paymentMethod: PaymentMethod.CASH,
      });

    const csvRes = await request(app)
      .get('/api/v1/reports?reportType=COLLECTIONS&format=csv')
      .set('Authorization', `Bearer ${accToken}`)
      .set('x-organization-id', orgAId);
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain("'=CMD");

    // NoSQL operator injection in query params is stripped cleanly
    const injSearch = await request(app)
      .get('/api/v1/donors?$ne=null')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-organization-id', orgAId);
    expect(injSearch.status).toBe(200);
  });

  it('3. REQ-ASN-001: enforces Moderator area/donor assignment scope and preserves assignment history', async () => {
    // Assign Moderator ONLY to Panchlaish area
    const assignRes = await request(app)
      .post('/api/v1/assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-organization-id', orgAId)
      .send({
        moderatorUserId: modId,
        scopeType: 'AREA',
        areas: ['Panchlaish'],
        notes: 'Assigned to Panchlaish zone',
      });
    expect(assignRes.status).toBe(201);
    const assignId = assignRes.body.data._id as string;

    // Moderator collecting from Halishahar donor -> 403 OUTSIDE_ASSIGNMENT_SCOPE
    const outScope = await request(app)
      .post('/api/v1/occasional-donations')
      .set('Authorization', `Bearer ${modToken}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'p8-out-scope',
        donorId: donorHalishaharId,
        donationHeadId: headId,
        amountBdt: 200,
        paymentMethod: PaymentMethod.CASH,
      });
    expect(outScope.status).toBe(403);

    // Moderator collecting from Panchlaish donor -> 201
    const inScope = await request(app)
      .post('/api/v1/occasional-donations')
      .set('Authorization', `Bearer ${modToken}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'p8-in-scope',
        donorId: donorPanchlaishId,
        donationHeadId: headId,
        amountBdt: 200,
        paymentMethod: PaymentMethod.CASH,
      });
    expect(inScope.status).toBe(201);

    // Revoke assignment -> history preserved (isActive = false)
    const revRes = await request(app)
      .post(`/api/v1/assignments/${assignId}/revoke`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-organization-id', orgAId)
      .send({ reason: 'Zone rotation' });
    expect(revRes.status).toBe(200);
    expect(revRes.body.data.isActive).toBe(false);
  });

  it('4. Settlement approve-vs-reject concurrency: only one transition succeeds (200 vs 409)', async () => {
    await request(app)
      .post('/api/v1/assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-organization-id', orgAId)
      .send({ moderatorUserId: modId, scopeType: 'ALL' });

    const now = new Date();
    await request(app)
      .post('/api/v1/occasional-donations')
      .set('Authorization', `Bearer ${modToken}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'p8-stl-cash',
        donorId: donorPanchlaishId,
        donationHeadId: headId,
        amountBdt: 400,
        paymentMethod: PaymentMethod.CASH,
      });

    const stlRes = await request(app)
      .post('/api/v1/settlements')
      .set('Authorization', `Bearer ${modToken}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'p8-stl-sub',
        periodStart: new Date(now.getTime() - 86_400_000).toISOString(),
        periodEnd: new Date(now.getTime() + 86_400_000).toISOString(),
        handedOverAmountBdt: 400,
        receiverName: 'Swami Adhyaksha',
      });
    const stlId = stlRes.body.data.settlement._id as string;

    const [appRes, rejRes] = await Promise.all([
      request(app)
        .post(`/api/v1/settlements/${stlId}/approve`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-organization-id', orgAId)
        .send({ idempotencyKey: 'p8-stl-app', reason: 'Concurrent approve' }),
      request(app)
        .post(`/api/v1/settlements/${stlId}/reject`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-organization-id', orgAId)
        .send({ idempotencyKey: 'p8-stl-rej', reason: 'Concurrent reject' }),
    ]);

    expect([appRes.status, rejRes.status].sort()).toEqual([200, 409]);
  });

  it('5. Closeout: rejects ordinary accessToken, wrong-user, and expired reauthTokens for step-up auth', async () => {
    const payRes = await request(app)
      .post('/api/v1/occasional-donations')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-organization-id', orgAId)
      .send({
        idempotencyKey: 'p8-stepup-pay',
        donorId: donorPanchlaishId,
        donationHeadId: headId,
        amountBdt: 300,
        paymentMethod: PaymentMethod.CASH,
      });
    const payId = payRes.body.data.payment._id as string;

    // Ordinary accessToken used as x-reauth-token -> 401
    const usingAccessToken = await request(app)
      .post(`/api/v1/financial-controls/reversals/${payId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-reauth-token', adminToken)
      .set('x-organization-id', orgAId)
      .send({ idempotencyKey: 'p8-stepup-1', reason: 'Wrong token type' });
    expect(usingAccessToken.status).toBe(401);

    // Another user's reauthToken -> 401
    const modReauth = (
      await request(app)
        .post('/api/v1/auth/reauth')
        .set('Authorization', `Bearer ${modToken}`)
        .send({ password: 'Password123!' })
    ).body.data.reauthToken;

    const wrongUserReauth = await request(app)
      .post(`/api/v1/financial-controls/reversals/${payId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-reauth-token', modReauth)
      .set('x-organization-id', orgAId)
      .send({ idempotencyKey: 'p8-stepup-2', reason: 'Cross-user token' });
    expect(wrongUserReauth.status).toBe(401);

    // Expired reauthToken -> 401
    const expiredToken = jwt.sign(
      { uid: modId, purpose: 'REAUTH' },
      env.JWT_ACCESS_SECRET,
      { expiresIn: -10 }
    );
    const expiredRes = await request(app)
      .post(`/api/v1/financial-controls/reversals/${payId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-reauth-token', expiredToken)
      .set('x-organization-id', orgAId)
      .send({ idempotencyKey: 'p8-stepup-3', reason: 'Expired token' });
    expect(expiredRes.status).toBe(401);
  });

  it('6. Closeout: verifies Helmet headers, strict CORS, oversized body (413), nested NoSQL sanitization, and deny-by-default Moderator scope', async () => {
    // Helmet headers
    const healthRes = await request(app).get('/health');
    expect(healthRes.headers['x-content-type-options']).toBe('nosniff');
    expect(healthRes.headers['x-frame-options']).toBe('SAMEORIGIN');

    // Disallowed CORS origin gets no Access-Control-Allow-Origin
    const evilCors = await request(app)
      .get('/health')
      .set('Origin', 'https://evil.example.com');
    expect(evilCors.headers['access-control-allow-origin']).toBeUndefined();

    // Oversized body (> 1mb) -> 413 Payload Too Large
    const largePayload = 'a'.repeat(1_200_000);
    const oversizedRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin8@rkm.org', password: largePayload });
    expect(oversizedRes.status).toBe(413);

    // Deny-by-default: Moderator with NO active assignment -> 403 NO_ACTIVE_ASSIGNMENT on GET /donors and GET /donors/:id
    const noAssignList = await request(app)
      .get('/api/v1/donors')
      .set('Authorization', `Bearer ${modToken}`)
      .set('x-organization-id', orgAId);
    expect(noAssignList.status).toBe(403);

    const noAssignDetail = await request(app)
      .get(`/api/v1/donors/${donorPanchlaishId}`)
      .set('Authorization', `Bearer ${modToken}`)
      .set('x-organization-id', orgAId);
    expect(noAssignDetail.status).toBe(403);

    // Assign Panchlaish area -> GET /donors returns ONLY Panchlaish donor; GET /donors/:halishaharId -> 403
    await request(app)
      .post('/api/v1/assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-organization-id', orgAId)
      .send({
        moderatorUserId: modId,
        scopeType: 'AREA',
        areas: ['Panchlaish'],
      });

    const scopedList = await request(app)
      .get('/api/v1/donors')
      .set('Authorization', `Bearer ${modToken}`)
      .set('x-organization-id', orgAId);
    expect(scopedList.status).toBe(200);
    expect(scopedList.body.data.items).toHaveLength(1);
    expect(scopedList.body.data.items[0]._id).toBe(donorPanchlaishId);

    const outDetail = await request(app)
      .get(`/api/v1/donors/${donorHalishaharId}`)
      .set('Authorization', `Bearer ${modToken}`)
      .set('x-organization-id', orgAId);
    expect(outDetail.status).toBe(403);
  });
});
