import { z } from 'zod';
import {
  CorrectionEntityType,
  CorrectionStatus,
} from '../models/CorrectionRequest.model';

export const createWaiverSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(128),
  monthlyDueId: z.string().trim().min(1),
  waivedAmountBdt: z.union([z.number(), z.string()]),
  reason: z.string().trim().min(3).max(500),
});

export const listWaiversQuerySchema = z.object({
  donorId: z.string().trim().optional(),
  monthlyDueId: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const submitCorrectionSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
  entityType: z.nativeEnum(CorrectionEntityType),
  entityId: z.string().trim().min(1),
  requestedChanges: z.record(z.unknown()),
  amountDeltaBdt: z.union([z.number(), z.string()]).optional(),
  reason: z.string().trim().min(3).max(500),
});

export const reviewCorrectionSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
  reason: z.string().trim().min(3).max(500),
});

export const listCorrectionsQuerySchema = z.object({
  status: z.nativeEnum(CorrectionStatus).optional(),
  entityType: z.nativeEnum(CorrectionEntityType).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const reversePaymentSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(128),
  reason: z.string().trim().min(3).max(500),
});

export const listReversalsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const closePeriodSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
  periodStart: z.coerce.date(),
  periodEnd: z.coerce.date(),
  reason: z.string().trim().min(3).max(500),
});

export const reopenPeriodSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
  reason: z.string().trim().min(3).max(500),
});
