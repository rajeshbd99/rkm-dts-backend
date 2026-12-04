import { Router } from 'express';
import { Permission } from '../constants/roles';
import { MonthlyPaymentController } from '../controllers/MonthlyPaymentController';
import {
  authenticate,
  requireOrgContext,
  requirePermission,
} from '../middleware/auth';

export const monthlyPaymentRouter = Router();

monthlyPaymentRouter.use(authenticate, requireOrgContext);

monthlyPaymentRouter.get(
  '/',
  requirePermission(Permission.DONOR_READ),
  MonthlyPaymentController.list
);
monthlyPaymentRouter.post(
  '/preview',
  requirePermission(Permission.PAYMENT_WRITE),
  MonthlyPaymentController.preview
);
monthlyPaymentRouter.post(
  '/',
  requirePermission(Permission.PAYMENT_WRITE),
  MonthlyPaymentController.create
);
monthlyPaymentRouter.post(
  '/apply-credit',
  requirePermission(Permission.PAYMENT_WRITE),
  MonthlyPaymentController.applyCredit
);
monthlyPaymentRouter.get(
  '/credit/:donorId',
  requirePermission(Permission.DONOR_READ),
  MonthlyPaymentController.creditSummary
);
monthlyPaymentRouter.get(
  '/credit/:donorId/reconcile',
  requirePermission(Permission.DONOR_READ),
  MonthlyPaymentController.reconcileCredit
);
