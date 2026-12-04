import { z } from 'zod';
import { DonorStatus } from '../models/Donor.model';

export const createDonorSchema = z.object({
  name: z.string().trim().min(2).max(160),
  phone: z.string().trim().max(25).optional().nullable(),
  alternatePhone: z.string().trim().max(25).optional().nullable(),
  email: z.string().email().optional().nullable().or(z.literal('')),
  profession: z.string().trim().max(120).optional().nullable(),
  address: z.string().trim().max(350).optional().nullable(),
  area: z.string().trim().max(120).optional().nullable(),
  upazila: z.string().trim().max(120).optional().nullable(),
  district: z.string().trim().max(120).optional().nullable(),
  division: z.string().trim().max(120).optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
  communicationConsent: z.boolean().default(true),
  assignedCollectorId: z.string().optional().nullable(),
  confirmDuplicate: z.boolean().optional(),
});

export const updateDonorSchema = createDonorSchema.partial().extend({
  status: z.enum([DonorStatus.ACTIVE, DonorStatus.INACTIVE]).optional(),
});

export const listDonorsQuerySchema = z.object({
  search: z.string().trim().optional(),
  status: z.nativeEnum(DonorStatus).optional(),
  area: z.string().trim().optional(),
  district: z.string().trim().optional(),
  assignedCollectorId: z.string().trim().optional(),
  sortBy: z.enum(['createdAt', 'name', 'donorCode']).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const mergeDonorsSchema = z.object({
  sourceDonorId: z.string().min(1),
  targetDonorId: z.string().min(1),
  reason: z.string().trim().min(3).max(500),
});

export const commitDonorImportSchema = z.object({
  rows: z
    .array(
      z.object({
        name: z.string().trim().min(2).max(160),
        phone: z.string().trim().optional().nullable(),
        alternatePhone: z.string().trim().optional().nullable(),
        email: z.string().trim().optional().nullable(),
        profession: z.string().trim().optional().nullable(),
        address: z.string().trim().optional().nullable(),
        area: z.string().trim().optional().nullable(),
        upazila: z.string().trim().optional().nullable(),
        district: z.string().trim().optional().nullable(),
        division: z.string().trim().optional().nullable(),
        communicationConsent: z.boolean().default(true),
      })
    )
    .min(1)
    .max(500),
});
