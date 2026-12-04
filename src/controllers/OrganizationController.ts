import { NextFunction, Request, Response } from 'express';
import { AuditLogModel } from '../models/AuditLog.model';
import { OrganizationService } from '../services/OrganizationService';
import { sendSuccess } from '../utils/apiResponse';
import {
  createOrganizationSchema,
  updateOrganizationProfileSchema,
  updateOrganizationStatusSchema,
} from '../validators/organization.validator';

export class OrganizationController {
  static async createByDeveloper(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const parsed = createOrganizationSchema.parse(req.body);
      const result = await OrganizationService.createOrganization(
        parsed,
        req.authUser!.id,
        res.locals.correlationId as string | undefined
      );
      sendSuccess(res, result, 'Organization created successfully', 201);
    } catch (err) {
      next(err);
    }
  }

  static async listByDeveloper(
    _req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const organizations = await OrganizationService.listOrganizationsForDeveloper();
      sendSuccess(res, { organizations }, 'Organizations retrieved');
    } catch (err) {
      next(err);
    }
  }

  static async updateStatusByDeveloper(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const parsed = updateOrganizationStatusSchema.parse(req.body);
      const org = await OrganizationService.updateOrganizationStatus(
        String(req.params.id),
        parsed.status,
        parsed.reason,
        req.authUser!.id,
        res.locals.correlationId as string | undefined
      );
      sendSuccess(res, { organization: org }, 'Organization status updated');
    } catch (err) {
      next(err);
    }
  }

  static async getTelemetry(
    _req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const telemetry = await OrganizationService.getDeveloperTelemetry();
      sendSuccess(res, telemetry, 'Developer telemetry retrieved');
    } catch (err) {
      next(err);
    }
  }

  static async getCurrentOrg(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const org = await OrganizationService.getOrganizationById(req.orgContext!.orgId);
      sendSuccess(res, { organization: org }, 'Organization profile retrieved');
    } catch (err) {
      next(err);
    }
  }

  static async updateCurrentOrg(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const parsed = updateOrganizationProfileSchema.parse(req.body);
      const org = await OrganizationService.updateOrganizationProfile(
        req.orgContext!.orgId,
        parsed,
        req.authUser!.id,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      sendSuccess(res, { organization: org }, 'Organization profile updated');
    } catch (err) {
      next(err);
    }
  }

  static async getOrgAuditLogs(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const limit = Math.min(Number(req.query.limit) || 50, 100);
      const logs = await AuditLogModel.find({ orgId: req.orgContext!.orgId })
        .sort({ timestamp: -1 })
        .limit(limit)
        .lean()
        .exec();
      sendSuccess(res, { logs }, 'Audit logs retrieved');
    } catch (err) {
      next(err);
    }
  }
}
