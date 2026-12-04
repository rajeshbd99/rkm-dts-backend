import { z } from 'zod';
import { MembershipStatus, OrgRole, OrgStatus, Permission } from '../constants/roles';

export const createOrganizationSchema = z.object({
  organizationCode: z
    .string()
    .trim()
    .min(2)
    .max(20)
    .regex(/^[A-Za-z0-9_-]+$/, 'Organization code must be alphanumeric with _ or -'),
  nameBn: z.string().trim().min(2).max(200),
  nameEn: z.string().trim().min(2).max(200),
  organizationType: z.enum(['HEADQUARTERS', 'BRANCH', 'SUB_CENTER']).default('BRANCH'),
  parentOrganizationId: z.string().optional().nullable(),
  status: z.enum([OrgStatus.PENDING_SETUP, OrgStatus.ACTIVE]).default(OrgStatus.ACTIVE),
  profile: z
    .object({
      address: z.string().trim().max(300).optional(),
      phone: z.string().trim().max(30).optional(),
      email: z.string().email().optional(),
    })
    .optional(),
  initialAdmin: z.object({
    name: z.string().trim().min(2).max(120),
    email: z.string().email(),
    password: z.string().min(8).max(128),
    phone: z.string().trim().max(20).optional(),
  }),
});

export const updateOrganizationStatusSchema = z.object({
  status: z.nativeEnum(OrgStatus),
  reason: z.string().trim().min(3).max(500),
});

export const updateOrganizationProfileSchema = z.object({
  nameBn: z.string().trim().min(2).max(200).optional(),
  nameEn: z.string().trim().min(2).max(200).optional(),
  profile: z
    .object({
      address: z.string().trim().max(300).optional(),
      phone: z.string().trim().max(30).optional(),
      email: z.string().email().optional(),
    })
    .optional(),
  receiptSettings: z
    .object({
      resetPolicy: z.enum(['ANNUAL', 'CONTINUOUS']).optional(),
      occasionalSeries: z.string().trim().min(1).max(10).optional(),
      monthlySeries: z.string().trim().min(1).max(10).optional(),
    })
    .optional(),
  featureFlags: z
    .object({
      expensesEnabled: z.boolean().optional(),
      autoApplyDonorCredit: z.boolean().optional(),
    })
    .optional(),
  approvalThresholds: z
    .object({
      highValueCorrectionPaisa: z.number().int().min(0).optional(),
    })
    .optional(),
});

export const createMemberSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().email(),
  password: z.string().min(8).max(128).optional(),
  phone: z.string().trim().max(20).optional(),
  role: z.nativeEnum(OrgRole),
  permissions: z.array(z.nativeEnum(Permission)).optional(),
});

export const updateMemberSchema = z.object({
  role: z.nativeEnum(OrgRole).optional(),
  permissions: z.array(z.nativeEnum(Permission)).optional(),
  status: z.nativeEnum(MembershipStatus).optional(),
  reason: z.string().trim().max(500).optional(),
});
