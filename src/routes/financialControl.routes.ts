import { Router } from 'express';
import { Permission } from '../constants/roles';
import { FinancialControlController } from '../controllers/FinancialControlController';
import {
  authenticate,
  requireAnyPermission,
  requireOrgContext,
  requirePermission,
} from '../middleware/auth';
import { requireStepUpAuth } from '../middleware/security';

export const financialControlRouter = Router();

financialControlRouter.use(authenticate, requireOrgContext);

// Waivers
financialControlRouter.get(
  '/waivers',
  requirePermission(Permission.FINANCIAL_READ),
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
  requireAnyPermission(Permission.FINANCIAL_READ, Permission.PAYMENT_WRITE),
  FinancialControlController.listCorrections
);
financialControlRouter.post(
  '/corrections',
  requirePermission(Permission.PAYMENT_WRITE),
  FinancialControlController.submitCorrection
);
financialControlRouter.post(
  '/corrections/:requestId/approve',
  requirePermission(Permission.CORRECTION_APPROVE),
  requireStepUpAuth,
  FinancialControlController.approveCorrection
);
financialControlRouter.post(
  '/corrections/:requestId/reject',
  requirePermission(Permission.CORRECTION_APPROVE),
  FinancialControlController.rejectCorrection
);

// Payment Reversals
financialControlRouter.get(
  '/reversals',
  requirePermission(Permission.FINANCIAL_READ),
  FinancialControlController.listReversals
);
financialControlRouter.post(
  '/reversals/:paymentId',
  requirePermission(Permission.REVERSAL_APPROVE),
  requireStepUpAuth,
  FinancialControlController.reversePayment
);

// Period Locks
financialControlRouter.get(
  '/periods',
  requirePermission(Permission.FINANCIAL_READ),
  FinancialControlController.listPeriods
);
financialControlRouter.post(
  '/periods/close',
  requirePermission(Permission.PERIOD_LOCK_MANAGE),
  FinancialControlController.closePeriod
);
financialControlRouter.post(
  '/periods/:lockId/reopen',
  requirePermission(Permission.PERIOD_LOCK_MANAGE),
  requireStepUpAuth,
  FinancialControlController.reopenPeriod
);
