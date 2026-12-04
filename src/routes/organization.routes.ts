import { Router } from 'express';
import { Permission } from '../constants/roles';
import { OrganizationController } from '../controllers/OrganizationController';
import {
  authenticate,
  requireOrgContext,
  requirePermission,
} from '../middleware/auth';

export const organizationRouter = Router();

organizationRouter.use(authenticate, requireOrgContext);

organizationRouter.get(
  '/current',
  requirePermission(Permission.ORG_PROFILE_READ),
  OrganizationController.getCurrentOrg
);

organizationRouter.patch(
  '/current',
  requirePermission(Permission.ORG_PROFILE_WRITE),
  OrganizationController.updateCurrentOrg
);

organizationRouter.get(
  '/audit-logs',
  requirePermission(Permission.AUDIT_READ),
  OrganizationController.getOrgAuditLogs
);
