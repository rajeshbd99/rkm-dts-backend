import { NextFunction, Request, Response } from 'express';
import { OccasionalDonationService } from '../services/OccasionalDonationService';
import { sendSuccess } from '../utils/apiResponse';
import {
  createOccasionalDonationSchema,
  listOccasionalDonationsQuerySchema,
} from '../validators/donation.validator';

export class OccasionalDonationController {
  static async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const parsed = createOccasionalDonationSchema.parse(req.body);
      const result = await OccasionalDonationService.create(
        req.orgContext!.orgId,
        parsed,
        req.authUser!.id,
        req.authUser!.name,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      sendSuccess(
        res,
        result,
        result.idempotentReplay
          ? 'Donation already finalized (idempotent replay)'
          : 'Occasional donation finalized',
        result.idempotentReplay ? 200 : 201
      );
    } catch (err) {
      next(err);
    }
  }

  static async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const query = listOccasionalDonationsQuerySchema.parse(req.query);
      const result = await OccasionalDonationService.list(
        req.orgContext!.orgId,
        query,
        req.authUser!.id,
        req.orgContext!.role
      );
      sendSuccess(res, result, 'Occasional donations retrieved');
    } catch (err) {
      next(err);
    }
  }

  static async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const donation = await OccasionalDonationService.getById(
        req.orgContext!.orgId,
        String(req.params.id)
      );
      sendSuccess(res, { donation }, 'Occasional donation retrieved');
    } catch (err) {
      next(err);
    }
  }
}
