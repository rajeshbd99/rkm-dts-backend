import { NextFunction, Request, Response } from 'express';
import { MembershipStatus } from '../constants/roles';
import { UserMembershipService } from '../services/UserMembershipService';
import { sendSuccess } from '../utils/apiResponse';
import {
  createMemberSchema,
  updateMemberSchema,
} from '../validators/organization.validator';

export class UserMembershipController {
  static async listMembers(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const members = await UserMembershipService.listMembers(req.orgContext!.orgId);
      sendSuccess(res, { members }, 'Organization members retrieved');
    } catch (err) {
      next(err);
    }
  }

  static async addMember(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const parsed = createMemberSchema.parse(req.body);
      const member = await UserMembershipService.addMember(
        req.orgContext!.orgId,
        parsed,
        req.authUser!.id,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      sendSuccess(res, { member }, 'Member added to organization', 201);
    } catch (err) {
      next(err);
    }
  }

  static async updateMember(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const parsed = updateMemberSchema.parse(req.body);
      const membership = await UserMembershipService.updateMember(
        req.orgContext!.orgId,
        String(req.params.membershipId),
        parsed,
        req.authUser!.id,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      sendSuccess(res, { membership }, 'Member updated');
    } catch (err) {
      next(err);
    }
  }

  static async deactivateMember(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const membership = await UserMembershipService.updateMember(
        req.orgContext!.orgId,
        String(req.params.membershipId),
        { status: MembershipStatus.INACTIVE, reason: 'Deactivated by Admin' },
        req.authUser!.id,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      sendSuccess(res, { membership }, 'Member deactivated');
    } catch (err) {
      next(err);
    }
  }
}
