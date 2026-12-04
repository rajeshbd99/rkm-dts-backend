import { Router } from 'express';
import { Permission } from '../constants/roles';
import { UserMembershipController } from '../controllers/UserMembershipController';
import {
  authenticate,
  requireOrgContext,
  requirePermission,
} from '../middleware/auth';

export const userRouter = Router();

userRouter.use(authenticate, requireOrgContext);

userRouter.get(
  '/',
  requirePermission(Permission.USER_READ),
  UserMembershipController.listMembers
);

userRouter.post(
  '/',
  requirePermission(Permission.USER_WRITE),
  UserMembershipController.addMember
);

userRouter.patch(
  '/:membershipId',
  requirePermission(Permission.USER_WRITE),
  UserMembershipController.updateMember
);

userRouter.delete(
  '/:membershipId',
  requirePermission(Permission.USER_WRITE),
  UserMembershipController.deactivateMember
);
