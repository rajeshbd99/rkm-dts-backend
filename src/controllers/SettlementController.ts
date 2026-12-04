import { NextFunction, Request, Response } from 'express';
import { SettlementService } from '../services/SettlementService';
import { sendSuccess } from '../utils/apiResponse';
import {
  listSettlementsQuerySchema,
  reviewSettlementSchema,
  submitSettlementSchema,
} from '../validators/settlement.validator';

export class SettlementController {
  static async submit(req: Request, res: Response, next: NextFunction) {
    try {
      const input = submitSettlementSchema.parse(req.body);
      const data = await SettlementService.submit(
        req.orgContext!.orgId,
        input,
        req.authUser!.id,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      return sendSuccess(
        res,
        data,
        data.idempotentReplay ? 'Settlement replayed' : 'Settlement submitted',
        data.idempotentReplay ? 200 : 201
      );
    } catch (err) {
      return next(err);
    }
  }

  static async approve(req: Request, res: Response, next: NextFunction) {
    try {
      const input = reviewSettlementSchema.parse(req.body);
      const data = await SettlementService.approve(
        req.orgContext!.orgId,
        String(req.params.settlementId),
        input,
        req.authUser!.id,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      return sendSuccess(res, data, 'Settlement approved');
    } catch (err) {
      return next(err);
    }
  }

  static async reject(req: Request, res: Response, next: NextFunction) {
    try {
      const input = reviewSettlementSchema.parse(req.body);
      const data = await SettlementService.reject(
        req.orgContext!.orgId,
        String(req.params.settlementId),
        input,
        req.authUser!.id,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      return sendSuccess(res, data, 'Settlement rejected');
    } catch (err) {
      return next(err);
    }
  }

  static async list(req: Request, res: Response, next: NextFunction) {
    try {
      const query = listSettlementsQuerySchema.parse(req.query);
      const data = await SettlementService.list(
        req.orgContext!.orgId,
        query,
        req.authUser!.id,
        req.orgContext!.role
      );
      return sendSuccess(res, data, 'Settlements retrieved');
    } catch (err) {
      return next(err);
    }
  }
}
