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
import { OrganizationModel } from '../src/models/Organization.model';
import { OrganizationMembershipModel } from '../src/models/OrganizationMembership.model';
import { RefreshTokenModel } from '../src/models/RefreshToken.model';
import { UserModel } from '../src/models/User.model';

describe('Phase 2: Authentication, RBAC, and Organization Isolation', () => {
  let mongod: MongoMemoryServer;
  const app = createApp();

  let developerId: string;
  let developerToken: string;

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
      RefreshTokenModel.deleteMany({}),
      AuditLogModel.deleteMany({}),
    ]);

    const passwordHash = await bcrypt.hash('DevPass123!', 10);
    const dev = await UserModel.create({
      name: 'Platform Developer',
      email: 'dev@rkm.org',
      passwordHash,
      platformRole: PlatformRole.DEVELOPER,
      status: UserStatus.ACTIVE,
    });
    developerId = dev._id.toString();

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: 'dev@rkm.org',
      password: 'DevPass123!',
    });
    expect(loginRes.status).toBe(200);
    developerToken = loginRes.body.data.accessToken as string;
  });

  it('creates organization via Developer Console, logs in Admin, and enforces /auth/me', async () => {
    const createRes = await request(app)
      .post('/api/v1/developer/organizations')
      .set('Authorization', `Bearer ${developerToken}`)
      .send({
        organizationCode: 'RKM-CHT',
        nameBn: 'রামকৃষ্ণ মিশন চট্টগ্রাম',
        nameEn: 'Ramakrishna Mission Chattogram',
        organizationType: 'BRANCH',
        status: OrgStatus.ACTIVE,
        initialAdmin: {
          name: 'Swami Adhyaksha',
          email: 'admin@rkmcht.org',
          password: 'AdminPass123!',
        },
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.data.organization.organizationCode).toBe('RKM-CHT');
    const orgId = createRes.body.data.organization._id as string;

    // Developer cannot access org-scoped profile without explicit membership
    const devOrgRes = await request(app)
      .get('/api/v1/organizations/current')
      .set('Authorization', `Bearer ${developerToken}`)
      .set('x-organization-id', orgId);
    expect(devOrgRes.status).toBe(403);

    // Admin logs in
    const adminLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'admin@rkmcht.org',
      password: 'AdminPass123!',
    });
    expect(adminLogin.status).toBe(200);
    const adminToken = adminLogin.body.data.accessToken as string;

    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.memberships).toHaveLength(1);
    expect(meRes.body.data.memberships[0].role).toBe(OrgRole.ADMIN);
  });

  it('rotates refresh tokens and revokes token family on reuse detection', async () => {
    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: 'dev@rkm.org',
      password: 'DevPass123!',
    });
    const refresh1 = loginRes.body.data.refreshToken as string;

    // First rotation succeeds
    const rot1 = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: refresh1 });
    expect(rot1.status).toBe(200);
    const refresh2 = rot1.body.data.refreshToken as string;
    expect(refresh2).not.toBe(refresh1);

    // Replaying refresh1 triggers reuse detection and revokes refresh2 as well
    const replay = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: refresh1 });
    expect(replay.status).toBe(401);
    expect(replay.body.code).toBe('TOKEN_REUSE_DETECTED');

    // Subsequent use of refresh2 must also fail because the family is revoked
    const afterReuse = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: refresh2 });
    expect(afterReuse.status).toBe(401);

    const reuseAudit = await AuditLogModel.findOne({
      actorUid: developerId,
      action: 'REFRESH_TOKEN_REUSE_DETECTED',
    });
    expect(reuseAudit).not.toBeNull();
  });

  it('enforces Web cookie + CSRF protection on refresh and logout', async () => {
    const agent = request.agent(app);
    const loginRes = await agent.post('/api/v1/auth/login').send({
      email: 'dev@rkm.org',
      password: 'DevPass123!',
      useCookieSession: true,
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.refreshToken).toBeUndefined();
    const csrfToken = loginRes.body.data.csrfToken as string;
    expect(csrfToken).toBeDefined();

    // Missing CSRF header fails
    const noCsrf = await agent.post('/api/v1/auth/refresh').send({});
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.code).toBe('CSRF_MISMATCH');

    // Valid CSRF header succeeds
    const withCsrf = await agent
      .post('/api/v1/auth/refresh')
      .set('x-csrf-token', csrfToken)
      .send({});
    expect(withCsrf.status).toBe(200);
    const nextCsrf = withCsrf.body.data.csrfToken as string;

    // Logout clears session
    const logoutRes = await agent
      .post('/api/v1/auth/logout')
      .set('x-csrf-token', nextCsrf)
      .send({});
    expect(logoutRes.status).toBe(200);
  });

  it('blocks inactive users and suspended/deactivated organizations', async () => {
    const createRes = await request(app)
      .post('/api/v1/developer/organizations')
      .set('Authorization', `Bearer ${developerToken}`)
      .send({
        organizationCode: 'RKM-DHK',
        nameBn: 'রামকৃষ্ণ মিশন ঢাকা',
        nameEn: 'Ramakrishna Mission Dhaka',
        status: OrgStatus.ACTIVE,
        initialAdmin: {
          name: 'Dhaka Admin',
          email: 'admin@rkmdhk.org',
          password: 'Password123!',
        },
      });
    const orgId = createRes.body.data.organization._id as string;

    const adminLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'admin@rkmdhk.org',
      password: 'Password123!',
    });
    const adminToken = adminLogin.body.data.accessToken as string;

    // Suspend org
    const suspendRes = await request(app)
      .patch(`/api/v1/developer/organizations/${orgId}/status`)
      .set('Authorization', `Bearer ${developerToken}`)
      .send({ status: OrgStatus.SUSPENDED, reason: 'Compliance review' });
    expect(suspendRes.status).toBe(200);

    const blockedOrgRes = await request(app)
      .get('/api/v1/organizations/current')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-organization-id', orgId);
    expect(blockedOrgRes.status).toBe(403);
    expect(blockedOrgRes.body.code).toBe('ORG_NOT_ACTIVE');

    // Reactivate org, then deactivate user
    await request(app)
      .patch(`/api/v1/developer/organizations/${orgId}/status`)
      .set('Authorization', `Bearer ${developerToken}`)
      .send({ status: OrgStatus.ACTIVE, reason: 'Review passed' });

    await UserModel.updateOne(
      { email: 'admin@rkmdhk.org' },
      { $set: { status: UserStatus.INACTIVE } }
    );

    const inactiveTokenRes = await request(app)
      .get('/api/v1/organizations/current')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-organization-id', orgId);
    expect(inactiveTokenRes.status).toBe(401);
    expect(inactiveTokenRes.body.code).toBe('ACCOUNT_INACTIVE');
  });

  it('enforces RBAC, last-active-Admin protection, and cross-organization isolation', async () => {
    const orgARes = await request(app)
      .post('/api/v1/developer/organizations')
      .set('Authorization', `Bearer ${developerToken}`)
      .send({
        organizationCode: 'RKM-A',
        nameBn: 'সংস্থা ক',
        nameEn: 'Org A',
        status: OrgStatus.ACTIVE,
        initialAdmin: {
          name: 'Admin A',
          email: 'admina@rkm.org',
          password: 'Password123!',
        },
      });
    const orgAId = orgARes.body.data.organization._id as string;
    const adminAMembershipId = orgARes.body.data.initialAdmin.membershipId as string;

    const orgBRes = await request(app)
      .post('/api/v1/developer/organizations')
      .set('Authorization', `Bearer ${developerToken}`)
      .send({
        organizationCode: 'RKM-B',
        nameBn: 'সংস্থা খ',
        nameEn: 'Org B',
        status: OrgStatus.ACTIVE,
        initialAdmin: {
          name: 'Admin B',
          email: 'adminb@rkm.org',
          password: 'Password123!',
        },
      });
    const orgBId = orgBRes.body.data.organization._id as string;

    const adminALogin = await request(app).post('/api/v1/auth/login').send({
      email: 'admina@rkm.org',
      password: 'Password123!',
    });
    const adminAToken = adminALogin.body.data.accessToken as string;

    // Cross-org isolation: Admin A cannot access Org B
    const crossOrgRes = await request(app)
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgBId);
    expect(crossOrgRes.status).toBe(403);
    expect(crossOrgRes.body.code).toBe('ORG_ACCESS_DENIED');

    // Last-active-Admin protection: cannot deactivate or demote last Admin A
    const deactivateLastAdmin = await request(app)
      .delete(`/api/v1/users/${adminAMembershipId}`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId);
    expect(deactivateLastAdmin.status).toBe(409);
    expect(deactivateLastAdmin.body.code).toBe('LAST_ADMIN_PROTECTION');

    // Add Moderator and Accountant in Org A
    const addModRes = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('x-organization-id', orgAId)
      .send({
        name: 'Mod A',
        email: 'moda@rkm.org',
        password: 'Password123!',
        role: OrgRole.MODERATOR,
      });
    expect(addModRes.status).toBe(201);

    const modLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'moda@rkm.org',
      password: 'Password123!',
    });
    const modToken = modLogin.body.data.accessToken as string;

    // Moderator cannot manage users or update org profile
    const modWriteUser = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${modToken}`)
      .set('x-organization-id', orgAId)
      .send({
        name: 'Unauthorized',
        email: 'unauth@rkm.org',
        password: 'Password123!',
        role: OrgRole.MODERATOR,
      });
    expect(modWriteUser.status).toBe(403);
  });
});
