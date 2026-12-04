import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { Permission } from '../constants/roles';
import {
  authenticate,
  requireAnyPermission,
  requireOrgContext,
  requirePermission,
} from '../middleware/auth';
import {
  AssignmentService,
  createAssignmentSchema,
} from '../services/AssignmentService';
import { sendSuccess } from '../utils/apiResponse';

export const assignmentRouter = Router();

assignmentRouter.use(authenticate, requireOrgContext);

assignmentRouter.get(
  '/',
  requireAnyPermission(Permission.USER_READ, Permission.PAYMENT_WRITE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await AssignmentService.list(
        req.orgContext!.orgId,
        req.authUser!.id,
        req.orgContext!.role,
        req.query.moderatorUserId ? String(req.query.moderatorUserId) : undefined
      );
      return sendSuccess(res, data, 'Moderator assignments retrieved');
    } catch (err) {
      return next(err);
    }
  }
);

assignmentRouter.post(
  '/',
  requirePermission(Permission.USER_WRITE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const input = createAssignmentSchema.parse(req.body);
      const data = await AssignmentService.assign(
        req.orgContext!.orgId,
        input,
        req.authUser!.id,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      return sendSuccess(res, data, 'Moderator assigned', 201);
    } catch (err) {
      return next(err);
    }
  }
);

assignmentRouter.post(
  '/:assignmentId/revoke',
  requirePermission(Permission.USER_WRITE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { reason } = z
        .object({ reason: z.string().trim().min(3).max(500) })
        .parse(req.body);
      const data = await AssignmentService.revoke(
        req.orgContext!.orgId,
        String(req.params.assignmentId),
        reason,
        req.authUser!.id,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      return sendSuccess(res, data, 'Moderator assignment revoked');
    } catch (err) {
      return next(err);
    }
  }
);
