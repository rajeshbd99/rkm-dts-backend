import { z } from 'zod';

export const listNotificationsQuerySchema = z.object({
  unreadOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const prepareWhatsAppSchema = z.object({
  donorId: z.string().trim().min(1),
  monthlyDueId: z.string().trim().optional(),
  paymentId: z.string().trim().optional(),
  lang: z.enum(['bn', 'en']).default('bn'),
});

export const reportQuerySchema = z.object({
  reportType: z
    .enum([
      'SUMMARY',
      'COLLECTIONS',
      'OUTSTANDING_DUES',
      'OVERDUE_DUES',
      'WAIVERS',
      'REVERSALS',
      'SETTLEMENTS',
      'COLLECTOR_PERFORMANCE',
      'DONOR_CREDITS',
    ])
    .default('SUMMARY'),
  periodType: z
    .enum(['DAILY', 'MONTHLY', 'CALENDAR_YEAR', 'FISCAL_YEAR_BD', 'CUSTOM'])
    .default('MONTHLY'),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
  format: z.enum(['json', 'csv', 'xlsx', 'pdf']).default('json'),
  lang: z.enum(['bn', 'en']).default('bn'),
});
