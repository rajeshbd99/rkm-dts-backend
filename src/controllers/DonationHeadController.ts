import { NextFunction, Request, Response } from 'express';
import { DonationHeadService } from '../services/DonationHeadService';
import { sendSuccess } from '../utils/apiResponse';
import {
  createDonationHeadSchema,
  updateDonationHeadSchema,
} from '../validators/donation.validator';

export class DonationHeadController {
  static async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const includeInactive = req.query.includeInactive === 'true';
      const heads = await DonationHeadService.list(
        req.orgContext!.orgId,
        includeInactive
      );
      sendSuccess(res, { heads }, 'Donation heads retrieved');
    } catch (err) {
      next(err);
    }
  }

  static async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const parsed = createDonationHeadSchema.parse(req.body);
      const head = await DonationHeadService.create(
        req.orgContext!.orgId,
        parsed,
        req.authUser!.id,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      sendSuccess(res, { head }, 'Donation head created', 201);
    } catch (err) {
      next(err);
    }
  }

  static async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const parsed = updateDonationHeadSchema.parse(req.body);
      const head = await DonationHeadService.update(
        req.orgContext!.orgId,
        String(req.params.id),
        parsed,
        req.authUser!.id,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      sendSuccess(res, { head }, 'Donation head updated');
    } catch (err) {
      next(err);
    }
  }
}
