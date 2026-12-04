import { z } from 'zod';
import { CampaignStatus } from '../models/Campaign.model';
import { DonationHeadStatus } from '../models/DonationHead.model';
import { PaymentMethod } from '../models/Payment.model';

export const createDonationHeadSchema = z.object({
  nameBn: z.string().trim().min(2).max(160),
  nameEn: z.string().trim().min(2).max(160),
  description: z.string().trim().max(500).optional().nullable(),
});

export const updateDonationHeadSchema = createDonationHeadSchema.partial().extend({
  status: z.nativeEnum(DonationHeadStatus).optional(),
});

export const createCampaignSchema = z.object({
  nameBn: z.string().trim().min(2).max(200),
  nameEn: z.string().trim().min(2).max(200),
  description: z.string().trim().max(600).optional().nullable(),
  donationHeadId: z.string().min(1),
  startDate: z.coerce.date(),
  endDate: z.coerce.date().optional().nullable(),
  status: z.nativeEnum(CampaignStatus).default(CampaignStatus.ACTIVE),
  targetAmountBdt: z.union([z.number(), z.string()]).optional().nullable(),
});

export const updateCampaignSchema = createCampaignSchema.partial();

export const createOccasionalDonationSchema = z.object({
  donorId: z.string().optional().nullable(),
  isAnonymous: z.boolean().default(false),
  walkInDonorName: z.string().trim().max(160).optional().nullable(),
  donationHeadId: z.string().min(1),
  campaignId: z.string().optional().nullable(),
  transactionDate: z.coerce.date().optional(),
  amountBdt: z.union([z.number(), z.string()]),
  paymentMethod: z.nativeEnum(PaymentMethod),
  transactionReference: z.string().trim().max(120).optional().nullable(),
  collectorId: z.string().optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
  idempotencyKey: z.string().trim().min(8).max(128),
});

export const listOccasionalDonationsQuerySchema = z.object({
  donorId: z.string().optional(),
  donationHeadId: z.string().optional(),
  campaignId: z.string().optional(),
  paymentMethod: z.nativeEnum(PaymentMethod).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
