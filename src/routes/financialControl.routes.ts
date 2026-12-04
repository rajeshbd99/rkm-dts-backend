import { Router } from 'express';
import { Permission } from '../constants/roles';
import { FinancialControlController } from '../controllers/FinancialControlController';
import {
  authenticate,
  requireOrgContext,
  requirePermission,
} from '../middleware/auth';

export const financialControlRouter = Router();

financialControlRouter.use(authenticate, requireOrgContext);

// Waivers
financialControlRouter.get(
  '/waivers',
  requirePermission(Permission.DONOR_READ),
  FinancialControlController.listWaivers
);
financialControlRouter.post(
  '/waivers',
  requirePermission(Permission.WAIVER_APPROVE),
  FinancialControlController.approveWaiver
);

// Correction Requests
financialControlRouter.get(
  '/corrections',
  requirePermission(Permission.DONOR_READ),
  FinancialControlController.listCorrections
);
financialControlRouter.post(
  '/corrections',
  requirePermission(Permission.PAYMENT_WRITE),
  FinancialControlController.submitCorrection
);
financialControlRouter.post(
  '/corrections/:requestId/approve',
  requirePermission(Permission.WAIVER_APPROVE),
  FinancialControlController.approveCorrection
);
financialControlRouter.post(
  '/corrections/:requestId/reject',
  requirePermission(Permission.WAIVER_APPROVE),
  FinancialControlController.rejectCorrection
);

// Payment Reversals
financialControlRouter.get(
  '/reversals',
  requirePermission(Permission.DONOR_READ),
  FinancialControlController.listReversals
);
financialControlRouter.post(
  '/reversals/:paymentId',
  requirePermission(Permission.REVERSAL_APPROVE),
  FinancialControlController.reversePayment
);

// Period Locks
financialControlRouter.get(
  '/periods',
  requirePermission(Permission.DONOR_READ),
  FinancialControlController.listPeriods
);
financialControlRouter.post(
  '/periods/close',
  requirePermission(Permission.ORG_PROFILE_WRITE),
  FinancialControlController.closePeriod
);
financialControlRouter.post(
  '/periods/:lockId/reopen',
  requirePermission(Permission.REVERSAL_APPROVE),
  FinancialControlController.reopenPeriod
);
