import { Router } from 'express';
import { Permission } from '../constants/roles';
import { SettlementController } from '../controllers/SettlementController';
import {
  authenticate,
  requireAnyPermission,
  requireOrgContext,
  requirePermission,
} from '../middleware/auth';

export const settlementRouter = Router();

settlementRouter.use(authenticate, requireOrgContext);

settlementRouter.get(
  '/',
  requireAnyPermission(Permission.FINANCIAL_READ, Permission.PAYMENT_WRITE),
  SettlementController.list
);
settlementRouter.post(
  '/',
  requirePermission(Permission.PAYMENT_WRITE),
  SettlementController.submit
);
settlementRouter.post(
  '/:settlementId/approve',
  requirePermission(Permission.SETTLEMENT_APPROVE),
  SettlementController.approve
);
settlementRouter.post(
  '/:settlementId/reject',
  requirePermission(Permission.SETTLEMENT_APPROVE),
  SettlementController.reject
);
