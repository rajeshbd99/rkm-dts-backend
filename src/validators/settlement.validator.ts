import { z } from 'zod';
import { SettlementStatus } from '../models/Settlement.model';

export const submitSettlementSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(128),
  collectorId: z.string().trim().optional(),
  periodStart: z.coerce.date(),
  periodEnd: z.coerce.date(),
  handedOverAmountBdt: z.union([z.number(), z.string()]),
  receiverName: z.string().trim().min(2).max(120),
  notes: z.string().trim().max(500).optional(),
});

export const reviewSettlementSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(128),
  reason: z.string().trim().min(3).max(500),
});

export const listSettlementsQuerySchema = z.object({
  status: z.nativeEnum(SettlementStatus).optional(),
  collectorId: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
