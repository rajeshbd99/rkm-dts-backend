import { Router } from 'express';
import { Permission } from '../constants/roles';
import { MonthlyDueController } from '../controllers/MonthlyDueController';
import {
  authenticate,
  requireOrgContext,
  requirePermission,
} from '../middleware/auth';

export const monthlyDueRouter = Router();

monthlyDueRouter.use(authenticate, requireOrgContext);

monthlyDueRouter.get(
  '/',
  requirePermission(Permission.DONOR_READ),
  MonthlyDueController.list
);
monthlyDueRouter.post(
  '/generate',
  requirePermission(Permission.ORG_PROFILE_WRITE),
  MonthlyDueController.generate
);
