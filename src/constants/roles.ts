export enum PlatformRole {
  USER = 'USER',
  DEVELOPER = 'DEVELOPER',
}

export enum OrgRole {
  ADMIN = 'ADMIN',
  MODERATOR = 'MODERATOR',
  ACCOUNTANT = 'ACCOUNTANT',
}

export enum UserStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
  SUSPENDED = 'SUSPENDED',
}

export enum OrgStatus {
  PENDING_SETUP = 'PENDING_SETUP',
  ACTIVE = 'ACTIVE',
  SUSPENDED = 'SUSPENDED',
  DEACTIVATED = 'DEACTIVATED',
}

export enum MembershipStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
}

export enum Permission {
  ORG_PROFILE_READ = 'org:profile:read',
  ORG_PROFILE_WRITE = 'org:profile:write',
  USER_READ = 'user:read',
  USER_WRITE = 'user:write',
  AUDIT_READ = 'audit:read',
  FINANCIAL_READ = 'financial:read',
  DONOR_READ = 'donor:read',
  DONOR_WRITE = 'donor:write',
  PAYMENT_WRITE = 'payment:write',
  WAIVER_APPROVE = 'waiver:approve',
  CORRECTION_APPROVE = 'correction:approve',
  REVERSAL_APPROVE = 'reversal:approve',
  PERIOD_LOCK_MANAGE = 'period:manage',
  SETTLEMENT_APPROVE = 'settlement:approve',
  REPORT_READ = 'report:read',
}

export const ROLE_DEFAULT_PERMISSIONS: Record<OrgRole, Permission[]> = {
  [OrgRole.ADMIN]: [
    Permission.ORG_PROFILE_READ,
    Permission.ORG_PROFILE_WRITE,
    Permission.USER_READ,
    Permission.USER_WRITE,
    Permission.AUDIT_READ,
    Permission.FINANCIAL_READ,
    Permission.DONOR_READ,
    Permission.DONOR_WRITE,
    Permission.PAYMENT_WRITE,
    Permission.WAIVER_APPROVE,
    Permission.CORRECTION_APPROVE,
    Permission.REVERSAL_APPROVE,
    Permission.PERIOD_LOCK_MANAGE,
    Permission.SETTLEMENT_APPROVE,
    Permission.REPORT_READ,
  ],
  [OrgRole.MODERATOR]: [
    Permission.ORG_PROFILE_READ,
    Permission.DONOR_READ,
    Permission.DONOR_WRITE,
    Permission.PAYMENT_WRITE,
  ],
  [OrgRole.ACCOUNTANT]: [
    Permission.ORG_PROFILE_READ,
    Permission.AUDIT_READ,
    Permission.FINANCIAL_READ,
    Permission.REPORT_READ,
  ],
};
