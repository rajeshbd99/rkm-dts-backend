import { z } from 'zod';
import { PaymentMethod } from '../models/Payment.model';
import { SubscriptionStatus } from '../models/Subscription.model';
import { MonthlyDueStatus } from '../models/MonthlyDue.model';

const monthKeyRegex = /^\d{4}-(0[1-9]|1[0-2])$/;

export const createSubscriptionSchema = z.object({
  donorId: z.string().trim().min(1),
  monthlyAmountBdt: z.union([z.number(), z.string()]),
  startDate: z.coerce.date().optional(),
  collectorId: z.string().trim().optional().nullable(),
  reference: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(1000).optional(),
});

export const updateSubscriptionSchema = z.object({
  monthlyAmountBdt: z.union([z.number(), z.string()]).optional(),
  effectiveFromMonthKey: z.string().regex(monthKeyRegex).optional(),
  amountChangeReason: z.string().trim().max(500).optional(),
  collectorId: z.string().trim().optional().nullable(),
  reference: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(1000).optional(),
});

export const subscriptionLifecycleSchema = z.object({
  reason: z.string().trim().max(500).optional(),
  resumeDate: z.coerce.date().optional(),
});

export const listSubscriptionsQuerySchema = z.object({
  donorId: z.string().trim().optional(),
  status: z.nativeEnum(SubscriptionStatus).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const generateDuesSchema = z.object({
  upToMonthKey: z.string().regex(monthKeyRegex).optional(),
  dueDay: z.coerce.number().int().min(1).max(28).default(5),
});

export const listMonthlyDuesQuerySchema = z.object({
  donorId: z.string().trim().optional(),
  subscriptionId: z.string().trim().optional(),
  monthKey: z.string().regex(monthKeyRegex).optional(),
  status: z.nativeEnum(MonthlyDueStatus).optional(),
  overdueOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const previewMonthlyPaymentSchema = z.object({
  donorId: z.string().trim().min(1),
  subscriptionId: z.string().trim().optional(),
  amountBdt: z.union([z.number(), z.string()]),
  applyCredit: z.boolean().optional(),
  advanceMonthsCount: z.coerce.number().int().min(0).max(24).default(0),
});

export const createMonthlyPaymentSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(128),
  donorId: z.string().trim().min(1),
  subscriptionId: z.string().trim().optional(),
  amountBdt: z.union([z.number(), z.string()]),
  paymentMethod: z.nativeEnum(PaymentMethod),
  transactionDate: z.coerce.date().optional(),
  transactionReference: z.string().trim().max(120).optional(),
  collectorId: z.string().trim().optional(),
  applyCredit: z.boolean().optional(),
  advanceMonthsCount: z.coerce.number().int().min(0).max(24).default(0),
  notes: z.string().trim().max(1000).optional(),
});

export const applyDonorCreditSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(128),
  donorId: z.string().trim().min(1),
  subscriptionId: z.string().trim().optional(),
  maxCreditBdt: z.union([z.number(), z.string()]).optional(),
});

export const listMonthlyPaymentsQuerySchema = z.object({
  donorId: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
