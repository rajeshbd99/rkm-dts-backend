process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/rkm_dts_test';
process.env.JWT_ACCESS_SECRET = 'test_access_secret_at_least_32_characters_long';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_at_least_32_characters_long';

import bcrypt from 'bcryptjs';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app';
import { OrgRole, OrgStatus, PlatformRole, UserStatus } from '../src/constants/roles';
import { AuditLogModel } from '../src/models/AuditLog.model';
import { CounterModel } from '../src/models/Counter.model';
import { DonorModel, DonorStatus } from '../src/models/Donor.model';
import { OrganizationModel } from '../src/models/Organization.model';
import { OrganizationMembershipModel } from '../src/models/OrganizationMembership.model';
import { UserModel } from '../src/models/User.model';
import { normalizeBdPhone } from '../src/utils/phone';

describe('Phase 3: Donor Management', () => {
  let mongod: MongoMemoryServer;
  const app = createApp();

  let adminAToken: string;
  let modAToken: string;
  let orgAId: string;
  let orgBId: string;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
  }, 60000);

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongod) {
      await mongod.stop();
    }
  });

  beforeEach(async () => {
    await Promise.all([
      UserModel.deleteMany({}),
      OrganizationModel.deleteMany({}),
      OrganizationMembershipModel.deleteMany({}),
      DonorModel.deleteMany({}),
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
        nameBn: 'চট্টগ্রাম',
        nameEn: 'Chattogram',
        status: OrgStatus.ACTIVE,
        initialAdmin: {
          name: 'Admin A',
          email: 'admina@rkm.org',
          password: 'Password123!',
        },
      });
    orgAId = orgARes.body.data.organization._id as string;

    const orgBRes = await request(app)
      .post('/api/v1/developer/organizations')
      .set('Authorization', `Bearer ${devToken}`)
      .send({
        organizationCode: 'RKM-DHK',
        nameBn: 'ঢাকা',
        nameEn: 'Dhaka',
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
  });

  it('normalizes Bangladeshi phone formats and rejects invalid numbers', () => {
    expect(normalizeBdPhone('01711223344')).toEqual({
      e164: '+8801711223344',
      local: '01711223344',
    });
    expect(normalizeBdPhone('+8801812-345678')).toEqual({
      e164: '+8801812345678',
      local: '01812345678',
    });
    expect(normalizeBdPhone('8801912345678')).toEqual({
      e164: '+8801912345678',
      local: '01912345678',
    });
    expect(() => normalizeBdPhone('12345')).toThrow();
  });

  it('allows shared phone numbers with duplicate warning confirmation', async () => {
    const first = await request(app)
      .post('/api/v1/donors')
      .set('Authorization', `Bearer ${modAToken}`)
      .set('x-organization-id', orgAId)
      .send({
        name: 'Anirban Sen',
        phone: '01711223344',
        area: 'Panchlaish',
        district: 'Chattogram',
      });
    expect(first.status).toBe(201);
    expect(first.body.data.donor.donorCode).toBe('DNR-00001');
    expect(first.body.data.donor.normalizedPhone).toBe('+8801711223344');

    // Second family member with same phone in +880 format triggers duplicate warning
    const warn = await request(app)
      .post('/api/v1/donors')
      .set('Authorization', `Bearer ${modAToken}`)
      .set('x-organization-id', orgAId)
      .send({
        name: 'Mita Sen',
        phone: '+8801711223344',
      });
    expect(warn.status).toBe(409);
    expect(warn.body.code).toBe('DUPLICATE_WARNING');

    // Confirmed creation succeeds with shared phone
    const confirmed = await request(app)
      .post('/api/v1/donors')
      .set('Authorization', `Bearer ${modAToken}`)
      .set('x-organization-id', orgAId)
      .send({
        name: 'Mita Sen',
        phone: '+8801711223344',
        confirmDuplicate: true,
      });
    expect(confirmed.status).toBe(201);
    expect(confirmed.body.data.donor.donorCode).toBe('DNR-00002');
    expect(confirmed.body.data.duplicateWarnings).toHaveLength(1);
  });

  it('supports search, filtering, sorting, and pagination', async () => {
    for (let i = 1; i <= 5; i++) {
      await request(app)
        .post('/api/v1/donors')
        .set('Authorization', `Bearer ${adminAToken}`)
        .set('x-organization-id', orgAId)
        .send({
          name: `Donor ${i}`,
          phone: `0171000000${i}`,
          district: i <= 3 ? 'Chattogram' : 'CoxsBazar',
        });
    }

    const page1 = await request(app)
      .get('/api/v1/donors?district=Chattogram&page=1&limit=2&sortBy=donorCode&sortOrder=asc')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId);

    expect(page1.status).toBe(200);
    expect(page1.body.data.items).toHaveLength(2);
    expect(page1.body.data.pagination.total).toBe(3);
    expect(page1.body.data.pagination.totalPages).toBe(2);
  });

  it('prevents deleting donor with financial history and enforces Admin-only merge', async () => {
    const d1 = await request(app)
      .post('/api/v1/donors')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({ name: 'Source Donor', phone: '01711000001' });
    const d2 = await request(app)
      .post('/api/v1/donors')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({ name: 'Target Donor', phone: '01711000002' });

    const sourceId = d1.body.data.donor._id as string;
    const targetId = d2.body.data.donor._id as string;

    await DonorModel.updateOne(
      { _id: sourceId },
      { $set: { hasFinancialHistory: true } }
    );

    // Cannot deactivate/delete donor with financial history
    const delRes = await request(app)
      .delete(`/api/v1/donors/${sourceId}`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId);
    expect(delRes.status).toBe(409);
    expect(delRes.body.code).toBe('DONOR_HAS_FINANCIAL_HISTORY');

    // Moderator cannot merge
    const modMerge = await request(app)
      .post('/api/v1/donors/merge')
      .set('Authorization', `Bearer ${modAToken}`)
      .set('x-organization-id', orgAId)
      .send({
        sourceDonorId: sourceId,
        targetDonorId: targetId,
        reason: 'Duplicate profile',
      });
    expect(modMerge.status).toBe(403);

    // Self-merge rejected
    const selfMerge = await request(app)
      .post('/api/v1/donors/merge')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({
        sourceDonorId: sourceId,
        targetDonorId: sourceId,
        reason: 'Invalid self merge',
      });
    expect(selfMerge.status).toBe(400);

    // Valid Admin merge preserves financial history on surviving donor
    const mergeRes = await request(app)
      .post('/api/v1/donors/merge')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({
        sourceDonorId: sourceId,
        targetDonorId: targetId,
        reason: 'Confirmed duplicate family entry',
      });
    expect(mergeRes.status).toBe(200);
    expect(mergeRes.body.data.survivingDonor.hasFinancialHistory).toBe(true);
    expect(mergeRes.body.data.mergedDonor.status).toBe(DonorStatus.MERGED);

    // Cross-org isolation: Admin A cannot access Org B donors
    const crossOrg = await request(app)
      .get('/api/v1/donors')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgBId);
    expect(crossOrg.status).toBe(403);
  });

  it('previews CSV import in memory with validation errors and commits valid rows', async () => {
    const csvContent = [
      'name,phone,area,district',
      'Subrata Roy,01712345678,Halishahar,Chattogram',
      'Invalid Phone,99999,Agrabad,Chattogram',
      'A,01812345678,Nasirabad,Chattogram',
    ].join('\n');

    const previewRes = await request(app)
      .post('/api/v1/donors/import/preview')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .attach('file', Buffer.from(csvContent, 'utf-8'), 'donors.csv');

    expect(previewRes.status).toBe(200);
    expect(previewRes.body.data.summary.totalRows).toBe(3);
    expect(previewRes.body.data.summary.validCount).toBe(1);
    expect(previewRes.body.data.summary.invalidCount).toBe(2);

    const validRows = previewRes.body.data.validRows as Array<Record<string, unknown>>;
    const commitRes = await request(app)
      .post('/api/v1/donors/import/commit')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({ rows: validRows });

    expect(commitRes.status).toBe(201);
    expect(commitRes.body.data.importedCount).toBe(1);
  });
});
