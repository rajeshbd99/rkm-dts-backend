import { NextFunction, Request, Response } from 'express';
import { DueGenerationService } from '../services/DueGenerationService';
import { sendSuccess } from '../utils/apiResponse';
import {
  generateDuesSchema,
  listMonthlyDuesQuerySchema,
} from '../validators/monthly.validator';

export class MonthlyDueController {
  static async generate(req: Request, res: Response, next: NextFunction) {
    try {
      const input = generateDuesSchema.parse(req.body ?? {});
      const data = await DueGenerationService.runForOrganization(
        req.orgContext!.orgId,
        {
          upToMonthKey: input.upToMonthKey,
          dueDay: input.dueDay,
          triggeredBy: 'MANUAL_ADMIN',
        }
      );
      return sendSuccess(res, data, 'Monthly due generation completed');
    } catch (err) {
      return next(err);
    }
  }

  static async list(req: Request, res: Response, next: NextFunction) {
    try {
      const query = listMonthlyDuesQuerySchema.parse(req.query);
      const data = await DueGenerationService.listDues(
        req.orgContext!.orgId,
        query,
        new Date(),
        req.authUser!.id,
        req.orgContext!.role
      );
      return sendSuccess(res, data, 'Monthly dues retrieved');
    } catch (err) {
      return next(err);
    }
  }
}
