import { NextFunction, Request, Response } from 'express';
import { CampaignStatus } from '../models/Campaign.model';
import { CampaignService } from '../services/CampaignService';
import { sendSuccess } from '../utils/apiResponse';
import {
  createCampaignSchema,
  updateCampaignSchema,
} from '../validators/donation.validator';

export class CampaignController {
  static async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const status = req.query.status as CampaignStatus | undefined;
      const campaigns = await CampaignService.list(req.orgContext!.orgId, status);
      sendSuccess(res, { campaigns }, 'Campaigns retrieved');
    } catch (err) {
      next(err);
    }
  }

  static async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const parsed = createCampaignSchema.parse(req.body);
      const campaign = await CampaignService.create(
        req.orgContext!.orgId,
        parsed,
        req.authUser!.id,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      sendSuccess(res, { campaign }, 'Campaign created', 201);
    } catch (err) {
      next(err);
    }
  }

  static async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const parsed = updateCampaignSchema.parse(req.body);
      const campaign = await CampaignService.update(
        req.orgContext!.orgId,
        String(req.params.id),
        parsed,
        req.authUser!.id,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      sendSuccess(res, { campaign }, 'Campaign updated');
    } catch (err) {
      next(err);
    }
  }
}
